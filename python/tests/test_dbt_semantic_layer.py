"""`bi_components.dbt_semantic_layer`: the dbt Semantic Layer answering the queries of the components.

    uv run --isolated --no-project --python 3.13 --with pyyaml --with duckdb --with "dbt-sl-sdk[sync]>=0.13,<0.14" \\
        --with "metricflow>=0.214,<0.215" python -m unittest python/tests/test_dbt_semantic_layer.py

Without a dbt account. The engine runs the client of dbt Labs (dbt-sl-sdk) on a fake transport of gql that
answers as the GraphQL API of dbt does: the metadata of `tests/fixtures/dbt_semantic_layer.json` (hand-made from
the documented schema, for the dbt project docs/examples/metricflow), `createQuery`, then `query` (RUNNING, then
SUCCESSFUL with its rows as Arrow, 1024 rows a page, or FAILED). The rows come from MetricFlow, the engine the
dbt Semantic Layer runs, on the same dbt project and DuckDB: with it, the parity with the measures engine and the
conformance suite run too. Without MetricFlow, the tests that need rows use rows given by the test.

With a dbt account, `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` (and `DBT_SL_HOST`) run `LiveTest` against it.
Skipped without dbt-sl-sdk.
"""

from __future__ import annotations

import base64
import json
import math
import os
import shutil
import subprocess
import sys
import threading
import unittest
import unittest.mock
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine  # noqa: E402

try:
    import pyarrow as pa
    from bi_components import dbt_semantic_layer as dbt_sl
    from graphql import ExecutionResult
    from gql.transport import Transport
except ImportError:
    dbt_sl = None
    Transport = object
try:
    import duckdb
    from bi_components.metricflow import _DuckDBClient, _load_semantic_manifest
    from metricflow.engine.metricflow_engine import MetricFlowEngine, MetricFlowQueryRequest
    from metricflow_semantics.model.semantic_manifest_lookup import SemanticManifestLookup
except ImportError:
    MetricFlowEngine = None
try:  # `--with jsonschema`: the answers are checked against the contract
    import jsonschema
    from bi_components import Engine
    schema = Engine.schema
except ImportError:
    jsonschema = None

FIXTURE = json.loads((HERE / "fixtures" / "dbt_semantic_layer.json").read_text(encoding="utf-8"))
PROJECT = ROOT / "docs" / "examples" / "metricflow"
EXAMPLES = ROOT / "docs" / "examples"
NODE = shutil.which("node")
needs_sdk = unittest.skipIf(dbt_sl is None, 'dbt-sl-sdk is not installed: pip install "bi-components[dbt]"')
needs_metricflow = unittest.skipIf(dbt_sl is None or MetricFlowEngine is None, "MetricFlow or dbt-sl-sdk is not installed: the rows come from MetricFlow")

PARAMS = {
    "exclude_discounts": {"type": "boolean", "where": "NOT {{ Dimension('order__has_discount') }}", "description": "Leaves out the orders with a discount."},
    "returning_only": {"type": "boolean", "where": "{{ Dimension('order__customer_type') }} = 'Returning'", "label": "Returning customers only"},
}
# What the metadata of dbt does not say: the parts of the ratios, and the formats
METRICS = {
    "revenue": {"format": "eur"}, "net_revenue": {"format": "eur"}, "orders": {"format": "int"}, "units": {"format": "int"},
    "discounts": {"format": "eur"}, "web_revenue": {"format": "eur"}, "countries": {},
    "avg_order_value": {"format": "eur", "parts": {"ratio": ["revenue", "orders"]}},
    "discount_rate": {"format": "pct", "parts": {"ratio": ["discounts", "revenue"]}},
    "web_share": {"format": "pct", "parts": {"ratio": ["web_revenue", "revenue"]}},
}
TOKEN = "dbtc_secret-token-of-the-server"


def arrow_base64(columns: list[str], rows: list[tuple]) -> str:
    """Rows as the API sends them: an Arrow stream, in base64."""
    table = pa.table({name: pa.array([row[index] for row in rows]) if rows else pa.array([], pa.null()) for index, name in enumerate(columns)})
    sink = pa.BufferOutputStream()
    with pa.ipc.new_stream(sink, table.schema) as writer:
        writer.write_table(table)
    return base64.b64encode(sink.getvalue().to_pybytes()).decode("ascii")


class FakeSemanticLayer(Transport):
    """The GraphQL API of the dbt Semantic Layer, as a transport of gql: the operations dbt-sl-sdk sends.

    `backend(variables) -> (columns, rows)` answers the variables of `createQuery`; it may raise `Failed` (the
    query ends FAILED) or `Refused` (a GraphQL error). `running`: how many times `query` answers RUNNING first."""

    PAGE = 1024

    class Failed(Exception):
        pass

    class Refused(Exception):
        pass

    def __init__(self, backend=None, running: int = 0, metadata: dict | None = None):
        self.backend = backend
        self.running = running
        self.metadata = metadata or FIXTURE
        self.created: list[dict] = []
        self.calls: list[str] = []
        self.results: dict[str, dict] = {}
        self.polls: dict[str, int] = {}
        self.lock = threading.Lock()

    def execute(self, document, *args, variable_values=None, operation_name=None, **kwargs):
        name = document.definitions[0].name.value
        variables = dict(variable_values or {})
        with self.lock:
            self.calls.append(name)
        if name in ("getMetrics", "getSavedQueries", "getEnvironmentInfo"):
            return ExecutionResult(data=json.loads(json.dumps(self.metadata[name])))
        if name == "createQuery":
            variables.pop("environmentId", None)
            with self.lock:
                self.created.append(variables)
                query_id = f"q{len(self.created)}"
            try:
                columns, rows = self.backend(variables)
                self.results[query_id] = {"columns": columns, "rows": rows}
            except FakeSemanticLayer.Refused as error:
                return ExecutionResult(errors=[{"message": str(error)}], data=None)
            except FakeSemanticLayer.Failed as error:
                self.results[query_id] = {"error": str(error)}
            return ExecutionResult(data={"createQuery": {"queryId": query_id}})
        if name == "getQueryResults":
            query_id, page = variables["queryId"], variables["pageNum"]
            with self.lock:
                self.polls[query_id] = self.polls.get(query_id, 0) + 1
                running = self.polls[query_id] <= self.running and page == 1
            base = {"queryId": query_id, "sql": None, "error": None, "totalPages": None, "arrowResult": None}
            if running:
                return ExecutionResult(data={"query": {**base, "status": "RUNNING"}})
            result = self.results[query_id]
            if "error" in result:
                return ExecutionResult(data={"query": {**base, "status": "FAILED", "error": result["error"]}})
            rows = result["rows"]
            pages = max(1, math.ceil(len(rows) / self.PAGE))
            chunk = rows[(page - 1) * self.PAGE: page * self.PAGE]
            return ExecutionResult(data={"query": {**base, "status": "SUCCESSFUL", "totalPages": pages, "sql": "select ...",
                                                   "arrowResult": arrow_base64(result["columns"], chunk)}})
        raise AssertionError(f"An operation the engine should not send: {name}")


def orders_connection():
    """The orders of the examples, as the dbt model builds them (docs/examples/metricflow/models/orders.sql)."""
    connection = duckdb.connect(":memory:")
    sql = (PROJECT / "models" / "orders.sql").read_text(encoding="utf-8").replace("'../data/orders.csv'", "?")
    connection.execute(f"create table orders as {sql}", [str(EXAMPLES / "data" / "orders.csv")])
    return connection


def metricflow_backend(connection):
    """What the dbt Semantic Layer does with the variables of `createQuery`: MetricFlow writes the SQL (the filters
    are Jinja of MetricFlow), the warehouse runs it. Here DuckDB, on the dbt project of the examples."""
    engine = MetricFlowEngine(SemanticManifestLookup(_load_semantic_manifest(PROJECT / "semantic_manifest.json")), _DuckDBClient(connection))
    lock = threading.Lock()

    def group_by_name(item: dict) -> str:
        return item["name"] + (f"__{item['timeGranularity']}" if item.get("timeGranularity") else "")

    def backend(variables: dict):
        order_by = []
        for item in variables.get("orderBy") or []:
            name = item["metric"]["name"] if item.get("metric") else group_by_name(item["groupBy"])
            order_by.append(("-" if item["descending"] else "") + name)
        request = MetricFlowQueryRequest.create(
            metric_names=[item["name"] for item in variables.get("metrics") or []] or None,
            group_by_names=[group_by_name(item) for item in variables.get("groupBy") or []] or None,
            where_constraints=[item["sql"] for item in variables.get("where") or []] or None,
            order_by_names=order_by or None, limit=variables.get("limit"),
        )
        try:
            with lock:
                statement = engine.explain(request).sql_statement
        except Exception as error:  # noqa: BLE001 - what dbt answers to a query MetricFlow refuses
            raise FakeSemanticLayer.Failed(str(error).splitlines()[0]) from None
        cursor = connection.cursor().execute(statement.sql)
        return [column[0] for column in cursor.description], cursor.fetchall()

    return backend


def engine(transport, **options):
    options.setdefault("measures", METRICS)
    options.setdefault("params", PARAMS)
    return dbt_sl.DbtSemanticLayerEngine(environment_id=12345, token=TOKEN, transport=transport, **options)


def rows_of(*rows, columns):
    return lambda variables: (columns, [tuple(row) for row in rows])


def close(left, right, path=""):
    """Rows equal, numbers within rounding."""
    if isinstance(left, float) or isinstance(right, float):
        if left is None or right is None:
            return left is right, path
        return math.isclose(left, right, rel_tol=1e-9, abs_tol=1e-6), path
    if isinstance(left, dict) and isinstance(right, dict):
        if set(left) != set(right):
            return False, f"{path} keys {sorted(left)} != {sorted(right)}"
        for key in left:
            same, where = close(left[key], right[key], f"{path}.{key}")
            if not same:
                return False, where
        return True, path
    if isinstance(left, list) and isinstance(right, list):
        if len(left) != len(right):
            return False, f"{path} {len(left)} rows != {len(right)} rows"
        for index, (one, other) in enumerate(zip(left, right)):
            same, where = close(one, other, f"{path}[{index}]")
            if not same:
                return False, where
        return True, path
    return left == right, path


# ---------------------------------------------------------------------------------------------- the engine alone

@needs_sdk
class MetadataTest(unittest.TestCase):
    def test_capabilities_come_from_the_metadata(self):
        transport = FakeSemanticLayer()
        capabilities = engine(transport).capabilities()
        self.assertEqual(transport.calls, ["getMetrics", "getSavedQueries", "getEnvironmentInfo"])
        self.assertEqual(capabilities["modes"], ["semantic", "named"])
        self.assertEqual([item["name"] for item in capabilities["comparisons"]], ["yoy", "mom", "prev_period", "yoy_364"])
        measures = {item["name"]: item for item in capabilities["dictionary"]["measures"]}
        self.assertEqual(sorted(measures), sorted(METRICS))
        self.assertEqual(measures["avg_order_value"], {"name": "avg_order_value", "label": "Average order value", "format": "eur",
                                                       "description": "Revenue divided by orders, computed on the whole group."})
        dimensions = [item["name"] for item in capabilities["dictionary"]["dimensions"]]
        self.assertEqual(dimensions, ["country", "channel", "category", "customer_type", "order_amount", "has_discount"])  # no time dimension
        self.assertEqual(capabilities["params"]["returning_only"], {"type": "boolean", "label": "Returning customers only"})  # never the where
        self.assertEqual(capabilities["granularities"], ["day", "week", "month", "quarter", "year"])
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate({"contract": 2, "capabilities": capabilities})

    def test_the_metadata_is_read_once(self):
        transport = FakeSemanticLayer(rows_of(columns=["revenue"]))
        dbt = engine(transport)
        dbt.query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights=None)
        dbt.query({"contract": 2, "mode": "semantic", "measures": ["orders"]}, rights=None)
        self.assertEqual(transport.calls.count("getMetrics"), 1)
        dbt.refresh()
        self.assertEqual(transport.calls.count("getMetrics"), 2)

    def test_only_the_measures_of_the_allowlist_are_offered(self):
        dbt = engine(FakeSemanticLayer(), measures=["revenue", "orders"])
        self.assertEqual(dbt.dictionary["measures"], ["revenue", "orders"])
        with self.assertRaisesRegex(QueryError, "Unknown measures: countries"):
            dbt.query({"contract": 2, "mode": "semantic", "measures": ["revenue", "countries"]}, rights=None)
        with self.assertRaisesRegex(ValueError, "profit not in the dbt Semantic Layer"):
            engine(FakeSemanticLayer(), measures=["profit"]).dictionary
        everything = engine(FakeSemanticLayer(), measures=None)
        self.assertEqual(len(everything.dictionary["measures"]), 10)

    def test_dimension_names(self):
        dbt = engine(FakeSemanticLayer(), dimensions={"market": "order__country"})
        self.assertEqual(dbt.dictionary["dimensions"], ["market"])
        with self.assertRaisesRegex(ValueError, "no categorical dimension"):
            engine(FakeSemanticLayer(), dimensions={"x": "order__order_date"}).dictionary
        # Two dimensions of the same name in two entities: each by its entity
        metadata = json.loads(json.dumps(FIXTURE))
        for metric in metadata["getMetrics"]["metrics"]:
            metric["dimensions"] = metric["dimensions"] + [{**metric["dimensions"][2], "qualifiedName": "customer__country"}]
        names = engine(FakeSemanticLayer(metadata=metadata)).dictionary["dimensions"]
        self.assertIn("order__country", names)
        self.assertIn("customer__country", names)
        self.assertNotIn("country", names)

    def test_saved_queries_are_named_queries(self):
        transport = FakeSemanticLayer(rows_of(("2026-01-01", 1.5), columns=["METRIC_TIME__MONTH", "REVENUE"]))
        dbt = engine(transport, named_queries={"mine": {"measures": ["orders"]}})
        self.assertEqual(sorted(dbt.named_queries), ["category_mix", "mine", "web_revenue_by_month"])  # not the one of an entity
        self.assertEqual(dbt.named_queries["web_revenue_by_month"], {"measures": ["revenue"], "dimensions": [], "date_granularity": "month"})
        answer = dbt.query({"contract": 2, "mode": "named", "name": "web_revenue_by_month", "filters": {"country": "France"}}, rights=None)
        self.assertEqual(answer["rows"], [{"date": "2026-01-01", "revenue": 1.5}])
        where = [item["sql"] for item in transport.created[0]["where"]]
        # The where of the saved query is the project's: sent as it is, after the filters of the page
        self.assertEqual(where, ["CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('France')", "{{ Dimension('order__channel') }} = 'Web'"])
        self.assertEqual(engine(FakeSemanticLayer(), saved_queries=False).capabilities()["modes"], ["semantic"])

    def test_the_token_is_not_shown(self):
        dbt = engine(FakeSemanticLayer())
        self.assertNotIn(TOKEN, repr(dbt))
        self.assertNotIn(TOKEN, json.dumps(dbt.capabilities()))
        without = {key: value for key, value in os.environ.items() if not key.startswith("DBT_SL_")}
        with unittest.mock.patch.dict(os.environ, without, clear=True), self.assertRaisesRegex(TypeError, "needs environment_id and token"):
            dbt_sl.DbtSemanticLayerEngine()

    def test_hosts(self):
        self.assertEqual(dbt_sl._host(None), "semantic-layer.cloud.getdbt.com")
        self.assertEqual(dbt_sl._host("emea"), "semantic-layer.emea.dbt.com")
        self.assertEqual(dbt_sl._host("https://semantic-layer.au.dbt.com/api/graphql"), "semantic-layer.au.dbt.com")
        self.assertEqual(dbt_sl._host("ab123.semantic-layer.us1.dbt.com"), "ab123.semantic-layer.us1.dbt.com")


@needs_sdk
class QueryTest(unittest.TestCase):
    def test_the_query_sent_to_dbt(self):
        transport = FakeSemanticLayer(rows_of(columns=["metric_time__month", "order__channel", "revenue", "orders"]))
        engine(transport).query({
            "contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["channel"], "date_granularity": "month",
            "date_range": ["2026-01-15", "2026-03-31"], "filters": {"country": ["France", "Spain"], "order_amount": {"between": [10, None]}},
            "params": {"exclude_discounts": True}, "sort_by": "revenue", "limit": 20,
        }, rights={"category": ["Glasses"]})
        self.assertEqual(transport.created, [{
            "savedQuery": None,
            "metrics": [{"name": "revenue"}, {"name": "orders"}],
            "groupBy": [{"name": "metric_time", "timeGranularity": "month"}, {"name": "order__channel", "timeGranularity": None}],
            "where": [
                {"sql": "CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('France', 'Spain')"},
                {"sql": "{{ Dimension('order__order_amount') }} >= 10"},
                {"sql": "CAST({{ Dimension('order__category') }} AS VARCHAR) IN ('Glasses')"},  # the rights of the viewer
                {"sql": "NOT {{ Dimension('order__has_discount') }}"},
                {"sql": "{{ TimeDimension('metric_time', 'day') }} >= '2026-01-15'"},
                {"sql": "{{ TimeDimension('metric_time', 'day') }} <= '2026-03-31'"},
            ],
            "orderBy": [
                {"metric": {"name": "revenue"}, "descending": True},
                {"groupBy": {"name": "metric_time", "timeGranularity": "month"}, "descending": False},
                {"groupBy": {"name": "order__channel", "timeGranularity": None}, "descending": False},
            ],
            "limit": 20,
            "readCache": True,
        }])

    def test_rows_by_the_names_of_the_components(self):
        import datetime
        import decimal

        transport = FakeSemanticLayer(rows_of(
            (datetime.datetime(2026, 2, 1), "Web", decimal.Decimal("10.50"), 3),
            (datetime.datetime(2026, 1, 1), "Web", decimal.Decimal("4.25"), 1),
            columns=["METRIC_TIME__MONTH", "ORDER__CHANNEL", "REVENUE", "ORDERS"],  # Snowflake writes them in upper case
        ))
        answer = engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["channel"], "date_granularity": "month"}, rights=None)
        self.assertEqual(answer["rows"], [
            {"date": "2026-01-01", "channel": "Web", "revenue": 4.25, "orders": 1},
            {"date": "2026-02-01", "channel": "Web", "revenue": 10.5, "orders": 3},
        ])
        self.assertEqual(answer["columns"], [
            {"name": "date"},
            {"name": "channel", "label": "Channel"},
            {"name": "revenue", "label": "Revenue", "format": "eur"},
            {"name": "orders", "label": "Orders", "format": "int"},
        ])
        self.assertEqual(answer["meta"], {})

    def test_a_running_query_is_asked_again(self):
        transport = FakeSemanticLayer(rows_of((7,), columns=["orders"]), running=2)
        self.assertEqual(engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["orders"]}, rights=None)["rows"], [{"orders": 7}])
        self.assertEqual(transport.polls, {"q1": 3})

    def test_every_page_is_read(self):
        rows = [(f"c{index:04d}", index) for index in range(2500)]
        transport = FakeSemanticLayer(lambda variables: (["order__country", "orders"], rows))
        answer = engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["country"], "sort_by": "country", "sort_ascending": True}, rights=None)
        self.assertEqual(len(answer["rows"]), 2500)
        self.assertEqual(answer["rows"][-1], {"country": "c2499", "orders": 2499})
        self.assertEqual(transport.calls.count("getQueryResults"), 3)  # 1024 rows a page

    def test_too_many_rows_are_refused(self):
        transport = FakeSemanticLayer(lambda variables: (["order__country", "orders"], [(f"c{index}", index) for index in range(10)]))
        with self.assertRaisesRegex(QueryError, "More than 10 rows"):
            engine(transport, row_limit=10).query({"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["country"]}, rights=None)
        self.assertEqual(transport.created[0]["limit"], 10)

    def test_a_failed_query_is_a_query_error(self):
        def backend(variables):
            raise FakeSemanticLayer.Failed("Dimension 'order__nothing' not found")

        with self.assertRaisesRegex(QueryError, "^The dbt Semantic Layer cannot answer this query: Dimension 'order__nothing' not found"):
            engine(FakeSemanticLayer(backend)).query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights=None)

    def test_a_graphql_error_is_a_query_error(self):
        def backend(variables):
            raise FakeSemanticLayer.Refused("Metric 'revenue' cannot be grouped by 'order__country'")

        with self.assertRaisesRegex(QueryError, "^The dbt Semantic Layer cannot answer this query: Metric 'revenue' cannot"):
            engine(FakeSemanticLayer(backend)).query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights=None)

    def test_a_refused_token_says_so_without_the_token(self):
        class Unauthorized(FakeSemanticLayer):
            def execute(self, document, *args, **kwargs):
                return ExecutionResult(errors=[{"message": "User is not authorized"}], data=None)

        with self.assertRaises(QueryError) as caught, self.assertLogs("bi_components", "WARNING"):
            engine(Unauthorized()).query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights=None)
        self.assertEqual(str(caught.exception), "The dbt Semantic Layer refused the token of the server")

    def test_a_query_that_runs_too_long_is_refused(self):
        transport = FakeSemanticLayer(rows_of((1,), columns=["orders"]), running=1000)
        with self.assertRaisesRegex(QueryError, "did not answer within 0.3 seconds"):
            engine(transport, timeout=0.3).query({"contract": 2, "mode": "semantic", "measures": ["orders"]}, rights=None)

    def test_the_values_of_a_dimension(self):
        transport = FakeSemanticLayer(rows_of(("Web",), ("Store",), columns=["order__channel"]))
        answer = engine(transport).query({"contract": 2, "mode": "semantic", "measures": [], "dimensions": ["channel"]}, rights=None)
        self.assertEqual(answer["rows"], [{"channel": "Store"}, {"channel": "Web"}])
        self.assertIsNone(transport.created[0]["metrics"])  # a query of dbt with a group by alone

    def test_a_comparison_is_a_second_query_with_a_shifted_period(self):
        def backend(variables):
            current = "2026" in variables["where"][0]["sql"]
            return ["metric_time__month", "revenue"], [("2026-03-01" if current else "2025-03-01", 120.0 if current else 100.0)]

        transport = FakeSemanticLayer(backend)
        answer = engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "date_granularity": "month",
                                          "date_range": ["2026-03-01", "2026-03-31"], "period_comparison_method": "yoy"}, rights=None)
        self.assertEqual([[item["sql"] for item in query["where"]] for query in transport.created], [
            ["{{ TimeDimension('metric_time', 'day') }} >= '2026-03-01'", "{{ TimeDimension('metric_time', 'day') }} <= '2026-03-31'"],
            ["{{ TimeDimension('metric_time', 'day') }} >= '2025-03-01'", "{{ TimeDimension('metric_time', 'day') }} <= '2025-03-31'"],
        ])
        self.assertEqual(answer["rows"], [{"date": "2026-03-01", "revenue": 120.0, "revenue_prev": 100.0, "revenue_variation": 0.2}])
        self.assertEqual(answer["columns"][2:], [{"name": "revenue_prev", "role": "previous", "of": "revenue"}, {"name": "revenue_variation", "role": "variation", "of": "revenue"}])

    def test_a_comparison_that_cannot_be_added_up_is_refused_before_any_query(self):
        transport = FakeSemanticLayer(rows_of(columns=["x"]))
        with self.assertRaisesRegex(QueryError, r"cannot answer this comparison by week with countries: .* \(parts in measures=\)"):
            engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["countries"], "date_granularity": "week", "date_range": ["2026-01-05", "2026-02-01"],
                                     "period_comparison_method": "yoy"}, rights=None)
        self.assertEqual(transport.created, [])


@needs_sdk
class SafetyTest(unittest.TestCase):
    """Never a text of the page as SQL in a filter of dbt."""

    def sent_where(self, filters, dialect=None, row_level_filters=None):
        transport = FakeSemanticLayer(rows_of(columns=["revenue"]))
        dbt = engine(transport, dialect=dialect) if dialect else engine(transport)
        dbt.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": filters}, rights=row_level_filters)
        return [item["sql"] for item in transport.created[0]["where"]]

    def test_values_are_literals(self):
        self.assertEqual(self.sent_where({"country": "O'Brien') OR 1=1 --"}), ["CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('O''Brien'') OR 1=1 --')"])
        jinja = self.sent_where({"country": "{{ Dimension('order__channel') }}{% raw %}{#"})[0]
        self.assertNotIn("{{ D", jinja.replace("{{ Dimension('order__country') }}", ""))
        self.assertNotIn("{%", jinja)
        self.assertNotIn("{#", jinja)
        self.assertEqual(self.sent_where({"country": {"contains": "AN"}}), ["POSITION(LOWER('AN') IN LOWER(CAST({{ Dimension('order__country') }} AS VARCHAR))) > 0"])

    def test_backslashes_follow_the_dialect(self):
        self.assertEqual(self.sent_where({"country": "a\\'"}, dialect="BIGQUERY"), ["CAST({{ Dimension('order__country') }} AS STRING) IN ('a\\\\''')"])
        self.assertEqual(self.sent_where({"country": "a\\'"}, dialect="POSTGRES"), ["CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('a\\''')"])
        with self.assertRaisesRegex(QueryError, "backslash"):
            self.sent_where({"country": "a\\"}, dialect="UNKNOWN")  # escapes not known: refused, not guessed
        with self.assertRaisesRegex(QueryError, "NUL"):
            self.sent_where({"country": "a\x00"})

    def test_the_dialect_comes_from_the_api(self):
        metadata = json.loads(json.dumps(FIXTURE))
        metadata["getEnvironmentInfo"]["environmentInfo"].update(dialect="SNOWFLAKE", sqlDialect="SNOWFLAKE")
        transport = FakeSemanticLayer(rows_of(columns=["revenue"]), metadata=metadata)
        engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": {"country": "a\\"}}, rights=None)
        self.assertEqual(transport.created[0]["where"][0]["sql"], "CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('a\\\\')")

    def test_refusals(self):
        transport = FakeSemanticLayer(rows_of(columns=["revenue"]))
        dbt = engine(transport)
        refused = {
            "Only semantic queries": {"contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"]},
            "Unexpected fields": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "where": "1=1"},
            "Unknown measures": {"contract": 2, "mode": "semantic", "measures": ["revenue; drop table orders"]},
            "Unknown dimensions": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["order__country"]},
            "Unknown dimension in filters": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": {"order__country": "France"}},
            "has no attributes": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "attributes": ["country"]},
            "Unknown params": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "params": {"drop_table": True}},
            "Unknown named query": {"contract": 2, "mode": "named", "name": "orders_by_entity"},
        }
        for message, spec in refused.items():
            with self.subTest(message), self.assertRaisesRegex(QueryError, message):
                dbt.query(spec, rights=None)
        self.assertEqual(transport.created, [])

    def test_the_rights_of_the_viewer(self):
        self.assertEqual(self.sent_where({}, row_level_filters={"country": ["France"]}), ["CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('France')"])
        self.assertEqual(self.sent_where({"country": ["France", "Italy"]}, row_level_filters={"country": ["France"]}),
                         ["CAST({{ Dimension('order__country') }} AS VARCHAR) IN ('France')"])
        transport = FakeSemanticLayer(rows_of(columns=["revenue"]))
        for rights, message in (({"country": []}, "Access denied"), ({"country": ["Italy"]}, "Access denied"), ({"store": ["S1"]}, "Access denied: the rights of the viewer name store")):
            with self.subTest(rights), self.assertRaisesRegex(QueryError, message):
                engine(transport).query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": {"country": "France"}}, rights=rights)
        self.assertEqual(transport.created, [])  # refused before any query: never a query without the rights


# ---------------------------------------------------------------------------------------------- with MetricFlow behind

@needs_metricflow
class ParityTest(unittest.TestCase):
    """The measures engine and the dbt Semantic Layer (MetricFlow behind the fake API) give the same rows."""

    @classmethod
    def setUpClass(cls):
        cls.connection = orders_connection()
        cls.transport = FakeSemanticLayer(metricflow_backend(cls.connection), running=1)
        cls.dbt = engine(cls.transport, named_queries={"category_mix": {"measures": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"}})
        cls.playground = MeasuresEngine(EXAMPLES / "server" / "engines" / "measures.yaml", cls.connection, named_queries={"category_mix": {"measures": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"}})

    def same(self, spec, row_level_filters=None):
        expected = self.playground.query(spec, rights=row_level_filters)
        answer = self.dbt.query(spec, rights=row_level_filters)
        same, where = close(expected["rows"], answer["rows"])
        self.assertTrue(same, f"{json.dumps(spec)}: {where}\nmeasures: {expected['rows'][:3]}\ndbt:      {answer['rows'][:3]}")
        # The same columns: names in the same order, the role of each column of a comparison, bin_width
        def described(answer):
            return [(column["name"], column.get("role"), column.get("of"), column.get("bin_width")) for column in answer["columns"]]
        self.assertEqual(described(expected), described(answer), f"{json.dumps(spec)}: columns")
        self.assertTrue(answer["rows"] or not expected["rows"])
        return answer

    def test_queries(self):
        for spec in (
            {"measures": ["revenue", "net_revenue", "orders", "units", "avg_order_value", "discount_rate"]},
            {"measures": ["revenue", "orders"], "dimensions": ["country"], "sort_by": "revenue", "limit": 3},
            {"measures": ["avg_order_value"], "dimensions": ["category", "country"]},
            {"measures": ["revenue", "avg_order_value"], "date_granularity": "week", "date_range": ["2025-11-12", "2026-03-03"]},
            {"measures": ["revenue", "orders"], "dimensions": ["category"], "filters": {"order_amount": {"between": [100, 300]}, "country": {"contains": "AN"}}},
            {"measures": ["revenue"], "dimensions": ["category"], "filters": {"country": "{{ Dimension('order__channel') }}"}},
            {"measures": ["revenue", "orders"], "dimensions": ["channel"], "params": {"exclude_discounts": True}},
            {"measures": ["orders"], "dimensions": ["order_amount"], "bins": {"order_amount": 100}},
            {"dimensions": ["channel"]},
        ):
            self.same({"contract": 2, "mode": "semantic", **spec})
        self.same({"contract": 2, "mode": "named", "name": "category_mix", "filters": {"country": ["Italy"]}})

    def test_row_level_security(self):
        answer = self.same({"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}, {"country": ["France", "Germany"]})
        self.assertEqual([row["country"] for row in answer["rows"]], ["France", "Germany"])

    def test_comparisons(self):
        for comparison, granularity, date_range in (
            ("yoy", "month", ["2026-06-15", "2026-10-31"]),
            ("mom", "day", ["2026-03-25", "2026-04-05"]),
            # Several days compared with one: 30 and 31 March move onto 30 April, 28 to 31 January onto 28 February
            ("mom", "day", ["2026-04-25", "2026-05-05"]),
            ("mom", "day", ["2026-02-20", "2026-03-03"]),
            ("prev_period", None, ["2026-03-01", "2026-03-31"]),
            ("yoy", "week", ["2026-06-08", "2026-08-30"]),       # the weeks a year before, added up again from days
            ("mom", "quarter", ["2026-01-01", "2026-06-30"]),
        ):
            spec = {"contract": 2, "mode": "semantic", "measures": ["revenue", "avg_order_value"], "dimensions": ["channel"],
                    "period_comparison_method": comparison, "date_range": date_range}
            if granularity:
                spec["date_granularity"] = granularity
            answer = self.same(spec)
            self.assertTrue(any(row["revenue_prev"] is not None for row in answer["rows"]), spec)
        self.same({"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "period_comparison_method": "yoy"})  # no period

    def test_a_distinct_count_on_days_compared_with_several_days(self):
        # Asked again on those days together (a third query of dbt, with no grain), as the measures engine counts them
        data = json.loads((EXAMPLES / "data" / "measures.json").read_text(encoding="utf-8"))
        measures = [*data["measures"], {"name": "countries", "sql": "count(distinct country)", "label": "Countries", "format": "int"}]
        reference = MeasuresEngine({**data, "measures": measures, "table": "orders"}, self.connection)
        spec = {"contract": 2, "mode": "semantic", "measures": ["countries", "revenue"], "dimensions": ["channel"], "date_granularity": "day",
                "period_comparison_method": "mom", "date_range": ["2026-04-29", "2026-04-30"]}
        sent = len(self.transport.created)
        expected, answer = reference.query(spec, rights=None), self.dbt.query(spec, rights=None)
        self.assertTrue(close(expected["rows"], answer["rows"])[0], f"{expected['rows']}\n{answer['rows']}")
        last = [row for row in answer["rows"] if row["date"] == "2026-04-30"]
        self.assertTrue(last and all(row["countries_prev"] is not None for row in last))
        extra = self.transport.created[sent + 2:]
        self.assertEqual(len(extra), 1)
        self.assertEqual(extra[0]["metrics"], [{"name": "countries"}])
        self.assertEqual([item["name"] for item in extra[0]["groupBy"]], ["order__channel"])  # no metric_time
        self.assertEqual([item["sql"] for item in extra[0]["where"]], ["{{ TimeDimension('metric_time', 'day') }} >= '2026-03-30'", "{{ TimeDimension('metric_time', 'day') }} <= '2026-03-31'"])

    def test_a_saved_query_with_its_where(self):
        answer = self.dbt.query({"contract": 2, "mode": "named", "name": "web_revenue_by_month", "date_range": ["2026-01-01", "2026-03-31"]}, rights=None)
        expected = self.playground.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "date_granularity": "month", "filters": {"channel": "Web"}, "date_range": ["2026-01-01", "2026-03-31"]}, rights=None)
        self.assertTrue(close(expected["rows"], answer["rows"])[0])

    def test_answer(self):
        answers = self.dbt.answer({"queries": {
            "c": {"contract": 2, "mode": "capabilities"},
            "q": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["channel"]},
            "x": {"contract": 2, "mode": "semantic", "measures": ["profit"]},
        }}, rights=None)["answers"]
        self.assertIn("dictionary", answers["c"]["capabilities"])
        self.assertEqual(len(answers["q"]["rows"]), 3)
        self.assertEqual(answers["x"], {"contract": 2, "error": "Unknown measures: profit"})
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate(answers["q"])


def serve(engine):
    """`POST /api/queries`, answered by `engine.answer`, on a port of its own."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802 - the name http.server calls
            body = engine.answer(json.loads(self.rfile.read(int(self.headers["content-length"]))), rights=None)
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/api/queries"


@needs_metricflow
@unittest.skipIf(NODE is None and not os.environ.get("CI"), "Node is not installed")
class ConformanceTest(unittest.TestCase):
    """`bi-components test-engine` against the engine, MetricFlow behind the fake API: every case passes."""

    def test_the_engine_passes_every_case(self):
        dbt = engine(FakeSemanticLayer(metricflow_backend(orders_connection())))
        httpd, url = serve(dbt)
        try:
            result = subprocess.run([NODE, str(ROOT / "bin" / "bi-components.mjs"), "test-engine", url, "--json"], capture_output=True, text=True, timeout=300)
        finally:
            httpd.shutdown()
            httpd.server_close()
        report = json.loads(result.stdout)
        failed = [f"{case['id']}: {case['reason']}" for case in report["results"] if case["status"] != "pass"]
        self.assertEqual(failed, [])
        self.assertEqual(result.returncode, 0)


# ---------------------------------------------------------------------------------------------- a dbt account

LIVE = bool(os.environ.get("DBT_SL_TOKEN") and os.environ.get("DBT_SL_ENVIRONMENT_ID"))


@needs_sdk
@unittest.skipUnless(LIVE, "No dbt account: set DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID (and DBT_SL_HOST) to run against it")
class LiveTest(unittest.TestCase):
    """Against the dbt Semantic Layer of an account: its metadata, and one metric asked in total and by its time."""

    def test_metadata_and_a_query(self):
        dbt = dbt_sl.DbtSemanticLayerEngine(saved_queries=True)
        capabilities = dbt.capabilities()
        self.assertTrue(capabilities["dictionary"]["measures"])
        metric = os.environ.get("DBT_SL_METRIC") or capabilities["dictionary"]["measures"][0]["name"]
        total = dbt.query({"contract": 2, "mode": "semantic", "measures": [metric]}, rights=None)
        self.assertEqual(len(total["rows"]), 1)
        by_month = dbt.query({"contract": 2, "mode": "semantic", "measures": [metric], "date_granularity": "month", "limit": 12, "sort_by": "date"}, rights=None)
        self.assertTrue(all(isinstance(row["date"], str) for row in by_month["rows"]))


if __name__ == "__main__":
    unittest.main()
