"""`bi_components.cube`: Cube answering the queries of the components, and its parity with the measures engine
on the orders of the examples.

    python3 -m unittest python/tests/test_cube.py

Without a Cube server, the answers of Cube are read from `tests/fixtures/cube_answers.json`: what Cube 1.8 answered to
each query these tests send, on the data model of docs/examples/cube. `tests/fixtures/cube_cases.json` holds queries
and the answers of the engine: the JavaScript port (src/connectors/cube.js, tests/cube.test.mjs) gives the same.
With a Cube server (docs/examples/cube/README.md):

    CUBE_URL=http://localhost:4000 python3 -m unittest python/tests/test_cube.py                 # against Cube
    CUBE_URL=http://localhost:4000 CUBE_RECORD=1 python3 -m unittest python/tests/test_cube.py   # and write the files

The same queries go to the measures engine (docs/examples/server/engines/measures.yaml and
docs/examples/data/measures.json) and to Cube: the rows must be the same, within rounding. The conformance
suite (`bi-components test-engine`) runs against the Cube engine too. Both need DuckDB; the conformance needs Node.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import os
import shutil
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine  # noqa: E402
from bi_components.cube import _http_transport as http_transport, CubeEngine  # noqa: E402

try:
    import duckdb
except ImportError:  # pragma: no cover - the parity tests are skipped
    duckdb = None
try:  # `--with jsonschema`: the answers are checked against the contract
    import jsonschema
    from bi_components import Engine
    schema = Engine.schema
except ImportError:
    jsonschema = None

EXAMPLES = ROOT / "docs" / "examples"
RECORDED = ROOT / "tests" / "fixtures" / "cube_answers.json"
# Queries and their answers, which src/connectors/cube.js gives too (tests/cube.test.mjs)
CASES = ROOT / "tests" / "fixtures" / "cube_cases.json"
CUBE_URL = os.environ.get("CUBE_URL")
RECORD = bool(CUBE_URL and os.environ.get("CUBE_RECORD"))
# The secret of docs/examples/cube/docker-compose.yml: an example's, never a real one
SECRET = os.environ.get("CUBEJS_API_SECRET", "dev-secret-for-the-example")
NODE = shutil.which("node")
needs_duckdb = unittest.skipIf(duckdb is None and not os.environ.get("CI"), "DuckDB is not installed")

# The params of the two files of measures, written as Cube filters
PARAMS = {
    "exclude_discounts": {"type": "boolean", "filters": [{"member": "orders.has_discount", "operator": "equals", "values": ["false"]}], "description": "Leaves out the orders with a discount."},
    "returning_only": {"type": "boolean", "filters": [{"member": "orders.customer_type", "operator": "equals", "values": ["Returning"]}], "label": "Returning customers only"},
}
NAMED_QUERIES = {"category_mix": {"measures": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"}}


# ---------------------------------------------------------------------------------------------- Cube, or its answers

def key(path: str, query: dict | None) -> str:
    return path if query is None else f"{path} {json.dumps(query, sort_keys=True)}"


class Answers:
    """The transport of the engine: Cube itself (CUBE_URL), or what it answered before. With CUBE_RECORD, the
    answers of Cube are kept, and written to RECORDED at the end."""

    def __init__(self):
        self.live = http_transport(CUBE_URL) if CUBE_URL else None
        self.recorded = json.loads(RECORDED.read_text(encoding="utf-8")) if RECORDED.is_file() and not RECORD else {}
        self.kept: dict[str, dict] = {}

    def __call__(self, path: str, query: dict | None, headers: dict) -> dict:
        if self.live is None:
            name = key(path, query)
            if name not in self.recorded:
                raise AssertionError(f"Not in {RECORDED.name}: {name[:300]}. Record it with a Cube server: CUBE_URL=... CUBE_RECORD=1")
            return json.loads(json.dumps(self.recorded[name]))
        answer = self.live(path, query, headers)
        if RECORD:
            # What the engine reads: `data`, an `error`, and the members of /meta. Not the SQL nor the timestamps.
            kept = {name: answer[name] for name in ("data", "error", "cubes") if name in answer}
            self.kept[key(path, query)] = kept
        return answer

    def save(self):
        if RECORD:
            old = json.loads(RECORDED.read_text(encoding="utf-8")) if RECORDED.is_file() else {}
            RECORDED.parent.mkdir(exist_ok=True)
            answers = {**old, **self.kept}
            # One answer per line: a new recording changes the lines of the queries that changed
            lines = [f"{json.dumps(name)}: {json.dumps(answers[name], separators=(',', ':'))}" for name in sorted(answers)]
            RECORDED.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")


ANSWERS = Answers()


def tearDownModule():  # noqa: N802 - the name unittest calls
    ANSWERS.save()


def engine(**options):
    return CubeEngine(CUBE_URL or "http://cube.invalid:4000", api_secret=SECRET, transport=ANSWERS, **options)


def cube_meta() -> dict:
    """The answer of Cube to /meta (recorded)."""
    return json.loads(json.dumps(ANSWERS("meta", None, engine()._headers(None))))


def orders_connection():
    """The orders of the examples, as the Cube model reads them: the SQL of docs/examples/cube/model/cubes/orders.yml."""
    import yaml

    model = yaml.safe_load((EXAMPLES / "cube" / "model" / "cubes" / "orders.yml").read_text(encoding="utf-8"))
    sql = model["cubes"][0]["sql"].replace("'../data/orders.csv'", "?")
    connection = duckdb.connect(":memory:")
    connection.execute(f"create table orders as {sql}", [str(EXAMPLES / "data" / "orders.csv")])
    return connection


def close(left, right, path=""):
    """Rows equal, numbers within rounding."""
    if isinstance(left, float) or isinstance(right, float):
        if left is None or right is None:
            return left is right, path
        return math.isclose(left, right, rel_tol=1e-9, abs_tol=1e-6), path
    if isinstance(left, dict) and isinstance(right, dict):
        if set(left) != set(right):
            return False, f"{path} keys {sorted(left)} != {sorted(right)}"
        for name in left:
            same, where = close(left[name], right[name], f"{path}.{name}")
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


# ---------------------------------------------------------------------------------------------- parity

@needs_duckdb
class ParityTest(unittest.TestCase):
    """The measures engine and Cube give the same rows."""

    @classmethod
    def setUpClass(cls):
        cls.connection = orders_connection()
        cls.cube = engine(params=PARAMS, named_queries=NAMED_QUERIES)
        cls.playground = MeasuresEngine(EXAMPLES / "server" / "engines" / "measures.yaml", cls.connection, named_queries=NAMED_QUERIES)
        data = json.loads((EXAMPLES / "data" / "measures.json").read_text(encoding="utf-8"))
        cls.examples = MeasuresEngine({**data, "table": "orders"}, cls.connection)

    def same(self, engine, spec, row_level_filters=None):
        expected = engine.query(spec, rights=row_level_filters)
        answer = self.cube.query(spec, rights=row_level_filters)
        same, where = close(expected["rows"], answer["rows"])
        self.assertTrue(same, f"{json.dumps(spec)}: {where}\nmeasures: {expected['rows'][:3]}\ncube:     {answer['rows'][:3]}")
        # The same columns: names in the same order, formats, the role of each column of a comparison, bin_width
        def described(answer):
            return [(column["name"], column.get("format"), column.get("role"), column.get("of"), column.get("bin_width")) for column in answer["columns"]]
        self.assertEqual(described(expected), described(answer), f"{json.dumps(spec)}: columns")
        self.assertTrue(answer["rows"] or not expected["rows"])
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate(answer)
        return answer

    def test_the_names_of_the_two_files_are_in_cube(self):
        dictionary = self.cube.dictionary
        for other in (self.playground, self.examples):
            self.assertLessEqual(set(other.dictionary["measures"]), set(dictionary["measures"]))
            self.assertLessEqual(set(other.dictionary["dimensions"]), set(dictionary["dimensions"]))
        self.assertEqual(dictionary["synonyms"]["aov"], "avg_order_value")
        self.assertEqual(self.cube.time_dimension, "orders.order_date")

    def test_totals(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "net_revenue", "orders", "units", "avg_order_value", "discount_rate"]})
        self.same(self.examples, {"contract": 2, "mode": "semantic", "measures": ["web_revenue", "web_share"]})
        # Nothing found: no revenue, and 0 orders
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders", "avg_order_value"], "filters": {"country": "Nowhere"}})

    def test_dimensions_sort_and_limit(self):
        for spec in (
            {"measures": ["revenue", "orders"], "dimensions": ["country"], "sort_by": "revenue", "limit": 3},
            {"measures": ["revenue"], "dimensions": ["country", "channel"], "sort_by": "revenue", "sort_ascending": True},
            {"measures": ["avg_order_value"], "dimensions": ["category", "country"]},
            {"measures": ["units"], "dimensions": ["channel"], "sort_by": "channel"},
            {"measures": ["discount_rate"], "dimensions": ["channel"], "sort_by": "discount_rate", "limit": 2},
        ):
            self.same(self.playground, {"contract": 2, "mode": "semantic", **spec})
        self.same(self.examples, {"contract": 2, "mode": "semantic", "measures": ["web_share"], "dimensions": ["customer_type"]})

    def test_time_series(self):
        for granularity in ("day", "week", "month", "quarter", "year"):
            self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "avg_order_value"], "date_granularity": granularity, "date_range": ["2025-11-12", "2026-03-03"]})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["channel"], "date_granularity": "month", "sort_by": "orders", "limit": 5})

    def test_filters(self):
        for filters in (
            {"country": ["France", "Spain"]},
            {"channel": "Web", "category": ["Glasses"]},
            {"order_amount": {"between": [100, 300]}},
            {"order_amount": {"between": [None, 50.5]}},
            {"country": {"contains": "AN"}},
            {"country": "O'Brien"},       # a quote: a value, nothing found
            {"country": "' OR 1=1 --"},   # a value too: Cube binds it as a parameter
        ):
            self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["category"], "filters": filters})

    def test_row_level_security(self):
        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
        answer = self.same(self.playground, spec, {"country": ["France", "Germany"]})
        self.assertEqual([row["country"] for row in answer["rows"]], ["France", "Germany"])
        with self.assertRaisesRegex(QueryError, "Access denied"):
            self.cube.query(spec, rights={"country": []})

    def test_params_and_options(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["channel"], "params": {"exclude_discounts": True}})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue"], "options": {"exclude_discounts": True}})
        self.same(self.examples, {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "params": {"returning_only": True}})
        with self.assertRaisesRegex(QueryError, "Unknown params"):
            self.cube.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "params": {"drop_table": True}}, rights=None)

    def test_comparisons(self):
        for comparison, granularity, date_range in (
            ("yoy", None, ["2026-06-01", "2026-08-31"]),  # the data starts on 2025-06-01
            ("yoy", "month", ["2026-06-15", "2026-10-31"]),
            ("yoy", "quarter", ["2026-07-01", "2026-11-29"]),
            ("mom", "month", ["2026-02-01", "2026-04-30"]),
            ("mom", "day", ["2026-03-25", "2026-04-05"]),
            # Several days compared with one: 30 and 31 March move onto 30 April, 28 to 31 January onto 28 February
            ("mom", "day", ["2026-04-25", "2026-05-05"]),
            ("mom", "day", ["2026-02-20", "2026-03-03"]),
            ("prev_period", None, ["2026-03-01", "2026-03-31"]),
            ("prev_period", "day", ["2026-04-01", "2026-04-20"]),
            ("prev_period", "week", ["2026-03-02", "2026-03-29"]),
            # The periods before are not periods of the current one: added up again from days
            ("yoy", "week", ["2026-06-08", "2026-08-30"]),
            ("mom", "quarter", ["2026-01-01", "2026-06-30"]),
            ("prev_period", "month", ["2026-03-15", "2026-05-20"]),
        ):
            spec = {"contract": 2, "mode": "semantic", "measures": ["revenue", "avg_order_value", "discount_rate"], "dimensions": ["channel"],
                    "period_comparison_method": comparison, "date_range": date_range}
            if granularity:
                spec["date_granularity"] = granularity
            answer = self.same(self.playground, spec)
            self.assertTrue(any(row["revenue_prev"] is not None for row in answer["rows"]), spec)  # something to compare with
        # Without a period: the whole data, compared with the year before it
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "period_comparison_method": "yoy"})

    def test_a_distinct_count_on_days_compared_with_several_days(self):
        # Counted on those days together, as the measures engine counts them: not added up
        data = json.loads((EXAMPLES / "data" / "measures.json").read_text(encoding="utf-8"))
        measures = [*data["measures"], {"name": "countries", "sql": "count(distinct country)", "label": "Countries", "format": "int"}]
        engine = MeasuresEngine({**data, "measures": measures, "table": "orders"}, self.connection)
        spec = {"contract": 2, "mode": "semantic", "measures": ["countries", "revenue"], "dimensions": ["channel"], "date_granularity": "day",
                "period_comparison_method": "mom", "date_range": ["2026-04-29", "2026-04-30"]}
        answer = self.same(engine, spec)
        last = [row for row in answer["rows"] if row["date"] == "2026-04-30"]
        self.assertTrue(last and all(row["countries_prev"] is not None for row in last))

    def test_histogram(self):
        # Cube groups by each amount, the engine puts them in bins: on one country, for a smaller recording
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["order_amount"], "bins": {"order_amount": 100}, "filters": {"country": "Belgium"}})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders", "avg_order_value"], "dimensions": ["order_amount", "channel"], "bins": {"order_amount": 250}, "sort_by": "orders", "limit": 4, "filters": {"country": "Belgium"}})

    def test_values_of_a_dimension(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "dimensions": ["channel"]})

    def test_named_queries(self):
        self.same(self.playground, {"contract": 2, "mode": "named", "name": "category_mix", "filters": {"country": ["Italy"]}})
        self.assertEqual(self.cube.capabilities()["modes"], ["semantic", "named"])
        with self.assertRaisesRegex(QueryError, "Unknown named query"):
            self.cube.query({"contract": 2, "mode": "named", "name": "everything"}, rights=None)


# ---------------------------------------------------------------------------------------------- the engine alone

class CubeEngineTest(unittest.TestCase):
    """What only the Cube engine does: the queries it sends, its capabilities, and what it refuses. No DuckDB."""

    @classmethod
    def setUpClass(cls):
        cls.engine = engine(params=PARAMS)

    def sent(self, spec, row_level_filters=None, **options):
        """The Cube queries an engine sends for a spec, answered from the recorded /meta and no rows."""
        meta = cube_meta()
        queries, tokens = [], []

        def transport(path, query, headers):
            tokens.append(headers.get("Authorization"))
            if path == "meta":
                return meta
            queries.append(query)
            return {"data": []}

        CubeEngine("http://cube.invalid", transport=transport, api_secret=SECRET, params=PARAMS, **options).query(spec, rights=row_level_filters)
        return queries, tokens

    def test_the_cube_query(self):
        queries, _ = self.sent({
            "contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "date_granularity": "month",
            "date_range": ["2026-01-15", "2026-02-10"], "sort_by": "revenue", "limit": 5,
            "filters": {"channel": ["Web", "Store"], "order_amount": {"between": [10, None]}, "category": {"contains": "glass"}, "customer_type": "New"},
            "params": {"exclude_discounts": True},
        }, {"country": ["France", "Spain"]})
        self.assertEqual(queries, [{
            "measures": ["orders.revenue"],
            "dimensions": ["orders.country"],
            "timeDimensions": [{"dimension": "orders.order_date", "granularity": "month", "dateRange": ["2026-01-15", "2026-02-10"]}],
            "filters": [
                {"member": "orders.channel", "operator": "equals", "values": ["Web", "Store"]},
                {"member": "orders.order_amount", "operator": "gte", "values": ["10"]},
                {"member": "orders.category", "operator": "contains", "values": ["glass"]},
                {"member": "orders.customer_type", "operator": "equals", "values": ["New"]},
                {"member": "orders.country", "operator": "equals", "values": ["France", "Spain"]},
                {"member": "orders.has_discount", "operator": "equals", "values": ["false"]},
            ],
            "order": [["orders.revenue", "desc"], ["orders.order_date", "asc"], ["orders.country", "asc"]],
            "limit": 5,
        }])

    def test_a_comparison_is_a_second_query_on_the_period_before(self):
        queries, _ = self.sent({"contract": 2, "mode": "semantic", "measures": ["revenue"], "date_granularity": "week", "period_comparison_method": "yoy", "date_range": ["2026-06-08", "2026-08-30"]})
        self.assertEqual([query["timeDimensions"] for query in queries], [
            [{"dimension": "orders.order_date", "granularity": "week", "dateRange": ["2026-06-08", "2026-08-30"]}],
            # A week a year before is not a week: by day, added up again in Python
            [{"dimension": "orders.order_date", "granularity": "day", "dateRange": ["2025-06-08", "2025-08-30"]}],
        ])
        queries, _ = self.sent({"contract": 2, "mode": "semantic", "measures": ["avg_order_value"], "date_granularity": "week", "period_comparison_method": "yoy", "date_range": ["2026-06-08", "2026-08-30"]})
        self.assertEqual(queries[1]["measures"], ["orders.revenue", "orders.orders"])  # the parts of the ratio (meta.ratio)

    def test_each_request_has_a_signed_token(self):
        _, tokens = self.sent({"contract": 2, "mode": "semantic", "measures": ["revenue"]})
        head, body, signature = tokens[-1].split(".")
        expected = hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
        self.assertEqual(base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4)), expected)
        claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        self.assertLessEqual(claims["exp"] - claims["iat"], 300)

    def test_the_security_context_goes_in_the_token(self):
        meta = cube_meta()
        seen = []

        def transport(path, query, headers):
            seen.append(json.loads(base64.urlsafe_b64decode(headers["Authorization"].split(".")[1] + "==")))
            return meta if path == "meta" else {"data": [{"orders.revenue": "1.5"}]}

        cube = CubeEngine("http://cube.invalid", transport=transport, api_secret=SECRET, security_context={"tenant": "a"})
        self.assertEqual(cube.query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights=None)["rows"], [{"revenue": 1.5}])
        self.assertEqual(seen[-1]["tenant"], "a")
        # A function: the claims of each query, from the rights of its viewer (the `user` of query, answer, Artifact.render)
        cube = CubeEngine("http://cube.invalid", transport=transport, api_secret=SECRET,
                           security_context=lambda user: {"countries": user["country"]} if user else {})
        answer = cube.answer({"q": {"contract": 2, "mode": "semantic", "measures": ["revenue"]}}, rights={"country": ["France"]})["answers"]["q"]
        self.assertEqual(answer["rows"], [{"revenue": 1.5}])
        self.assertEqual(seen[-1]["countries"], ["France"])
        self.assertNotIn("countries", seen[0])  # /meta: no viewer
        with self.assertRaisesRegex(TypeError, "api_secret"):
            CubeEngine("http://cube.invalid", transport=transport, token="t", security_context={"x": 1})

    def test_a_token_for_a_page(self):
        answer = CubeEngine("http://cube.invalid", api_secret=SECRET, transport=lambda *args: {}).page_token({"countries": ["France"]}, expires_in=60)
        self.assertEqual(answer["expires_in"], 60)
        head, body, signature = answer["token"].split(".")
        expected = hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
        self.assertEqual(base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4)), expected)
        claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        self.assertEqual((claims["countries"], claims["exp"] - claims["iat"]), (["France"], 60))
        with self.assertRaisesRegex(TypeError, "api_secret"):
            CubeEngine("http://cube.invalid", token="t", transport=lambda *args: {}).page_token()

    def test_continue_wait_is_asked_again(self):
        meta = cube_meta()
        answers = [{"error": "Continue wait"}, {"data": [{"orders.orders": "3836"}]}]

        def transport(path, query, headers):
            return meta if path == "meta" else answers.pop(0)

        cube = CubeEngine("http://cube.invalid", transport=transport)
        self.assertEqual(cube.query({"contract": 2, "mode": "semantic", "measures": ["orders"]}, rights=None)["rows"], [{"orders": 3836}])

    def test_an_error_of_cube_is_a_query_error(self):
        meta = cube_meta()
        cube = CubeEngine("http://cube.invalid", transport=lambda path, query, headers: meta if path == "meta" else {"error": "Something went wrong"})
        with self.assertRaisesRegex(QueryError, "Cube cannot answer this query: Something went wrong"):
            cube.query({"contract": 2, "mode": "semantic", "measures": ["orders"]}, rights=None)
        self.assertEqual(cube.answer({"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["orders"]}}}, rights=None)["answers"]["a"],
                         {"contract": 2, "error": "Cube cannot answer this query: Something went wrong"})

    def test_too_many_rows_are_refused(self):
        meta = cube_meta()
        rows = [{"orders.order_date.day": f"2026-01-{day:02d}T00:00:00.000", "orders.revenue": "1"} for day in range(1, 4)]
        cube = CubeEngine("http://cube.invalid", row_limit=3, transport=lambda path, query, headers: meta if path == "meta" else {"data": rows})
        with self.assertRaisesRegex(QueryError, "More than 3 rows"):
            cube.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "date_granularity": "day"}, rights=None)

    def test_capabilities_come_from_meta(self):
        capabilities = self.engine.capabilities()
        self.assertNotIn("contract", capabilities)  # at the top of the answer, next to capabilities: never inside
        self.assertEqual(capabilities["modes"], ["semantic"])
        self.assertEqual([item["name"] for item in capabilities["comparisons"]], ["yoy", "mom", "prev_period", "yoy_364"])
        revenue = next(item for item in capabilities["dictionary"]["measures"] if item["name"] == "revenue")
        self.assertEqual(revenue, {"name": "revenue", "label": "Revenue", "format": "eur", "description": "Revenue of the orders, before discounts.", "synonyms": ["sales", "turnover"]})
        names = [item["name"] for item in capabilities["dictionary"]["dimensions"]]
        self.assertEqual(names, ["country", "channel", "category", "customer_type", "order_amount", "has_discount"])  # not the time dimension
        self.assertEqual(capabilities["params"]["returning_only"], {"type": "boolean", "label": "Returning customers only"})  # never the filters
        self.assertIn("- revenue: Revenue", self.engine.prompt_text())
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate({"contract": 2, "capabilities": capabilities})

    def test_names_that_two_cubes_share_get_their_full_name(self):
        meta = cube_meta()
        other = json.loads(json.dumps(meta["cubes"][0]).replace('"orders.', '"returns.'))
        other["name"] = "returns"
        meta["cubes"].append(other)
        cube = CubeEngine("http://cube.invalid", time_dimension="orders.order_date", transport=lambda path, query, headers: meta)
        self.assertIn("orders__revenue", cube.dictionary["measures"])
        self.assertIn("returns__country", cube.dictionary["dimensions"])
        cube = CubeEngine("http://cube.invalid", cubes=["orders"], transport=lambda path, query, headers: meta)
        self.assertIn("revenue", cube.dictionary["measures"])
        with self.assertRaisesRegex(ValueError, "time_dimension"):
            CubeEngine("http://cube.invalid", time_dimension="orders.country", transport=lambda path, query, headers: meta).dictionary

    def test_refusals(self):
        refused = {
            "Only semantic queries": {"contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"]},
            "Unexpected fields": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "where": "1=1"},
            "Unknown measures": {"contract": 2, "mode": "semantic", "measures": ["orders.revenue"]},
            "Unknown dimensions": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["orders.country"]},
            "Unknown dimension in filters": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": {"discount": 0}},
            "Cube has no attributes": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "attributes": ["country"]},
            # A distinct count cannot be added up from other groups
            "cannot answer a histogram": {"contract": 2, "mode": "semantic", "measures": ["countries"], "dimensions": ["order_amount"], "bins": {"order_amount": 100}},
            "cannot answer this comparison by week": {"contract": 2, "mode": "semantic", "measures": ["countries"], "date_granularity": "week", "period_comparison_method": "yoy", "date_range": ["2026-01-05", "2026-02-01"]},
        }
        for message, spec in refused.items():
            with self.subTest(message), self.assertRaisesRegex(QueryError, message):
                self.sent(spec)


# ---------------------------------------------------------------------------------------------- shared with JavaScript

class SharedCasesTest(unittest.TestCase):
    """The cases of tests/fixtures/cube_cases.json, which tests/cube.test.mjs runs on src/connectors/cube.js. With
    CUBE_RECORD, the answers of the engine are written to the file."""

    @classmethod
    def setUpClass(cls):
        cls.cases = json.loads(CASES.read_text(encoding="utf-8"))
        cls.engine = engine(params=cls.cases["params"], named_queries=cls.cases["named_queries"])

    def test_answers(self):
        for case in self.cases["answers"]:
            answer = self.engine.query(case["spec"], rights=case.get("row_level_filters"))
            if RECORD:
                case["answer"] = answer
                continue
            with self.subTest(case["name"]):
                same, where = close(case["answer"], answer)
                self.assertTrue(same, where)
                self.assertEqual(list(answer["rows"][0]) if answer["rows"] else [], list(case["answer"]["rows"][0]) if case["answer"]["rows"] else [])
        if RECORD:
            CASES.write_text(json.dumps(self.cases, indent=1) + "\n", encoding="utf-8")

    def test_refusals(self):
        meta = cube_meta()
        cube = CubeEngine("http://cube.invalid", params=self.cases["params"], named_queries=self.cases["named_queries"],
                           transport=lambda path, query, headers: meta if path == "meta" else {"data": []})
        for case in self.cases["refusals"]:
            with self.subTest(case["error"]), self.assertRaisesRegex(QueryError, case["error"]):
                cube.query(case["spec"], rights=case.get("row_level_filters"))

    def test_cube_queries(self):
        meta = cube_meta()
        for case in self.cases["sent"]:
            sent = []

            def transport(path, query, headers):
                if path == "meta":
                    return meta
                sent.append(query)
                return {"data": []}

            CubeEngine("http://cube.invalid", transport=transport, params=self.cases["params"]).query(case["spec"], rights=case.get("row_level_filters"))
            self.assertEqual(sent, case["queries"], case["name"])


# ---------------------------------------------------------------------------------------------- conformance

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


@unittest.skipIf(NODE is None and not os.environ.get("CI"), "Node is not installed")
class ConformanceTest(unittest.TestCase):
    """`bi-components test-engine` against the Cube engine: every case passes."""

    def test_the_cube_engine_passes_every_case(self):
        httpd, url = serve(engine())
        try:
            result = subprocess.run([NODE, str(ROOT / "bin" / "bi-components.mjs"), "test-engine", url, "--json"], capture_output=True, text=True, timeout=180)
        finally:
            httpd.shutdown()
            httpd.server_close()
        report = json.loads(result.stdout)
        # bins is optional, and cube_answers.json records no histogram: the case is skipped
        failed = [f"{case['id']}: {case['reason']}" for case in report["results"] if case["status"] != "pass" and (case["id"], case["status"]) != ("bins", "skip")]
        self.assertEqual(failed, [])
        self.assertEqual(report["names"], {"measure": "revenue", "dimension": "country", "comparison": "prev_period"})
        self.assertEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
