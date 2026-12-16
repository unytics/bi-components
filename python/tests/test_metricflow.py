"""`bi_components.metricflow`: MetricFlow answering the queries of the components, and its parity with the
measures engine on the orders of the examples.

    uv run --isolated --no-project --python 3.13 --with pyyaml --with duckdb --with "metricflow>=0.214,<0.215" \\
        python -m unittest python/tests/test_metricflow.py

The same queries go to the measures engine (docs/examples/server/engines/measures.yaml and
docs/examples/data/measures.json) and to MetricFlow (the dbt project docs/examples/metricflow): the rows must
be the same, within rounding. Skipped when MetricFlow or DuckDB is not installed. With dbt (dbt-metricflow
and dbt-duckdb), a test also checks that docs/examples/metricflow/semantic_manifest.json is the one dbt writes.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine  # noqa: E402

try:
    import duckdb
    from bi_components.metricflow import MetricFlowEngine
except ImportError:
    MetricFlowEngine = None
try:  # `--with jsonschema`: the answers are checked against the contract
    import jsonschema
    from bi_components import Engine
    schema = Engine.schema
except ImportError:
    jsonschema = None

PROJECT = ROOT / "docs" / "examples" / "metricflow"
EXAMPLES = ROOT / "docs" / "examples"
needs_metricflow = unittest.skipIf(MetricFlowEngine is None, 'MetricFlow is not installed: pip install "bi-components[metricflow]"')

# The params of the two files of measures, written as filters of MetricFlow
PARAMS = {
    "exclude_discounts": {"type": "boolean", "where": "NOT {{ Dimension('order__has_discount') }}", "description": "Leaves out the orders with a discount."},
    "returning_only": {"type": "boolean", "where": "{{ Dimension('order__customer_type') }} = 'Returning'", "label": "Returning customers only"},
}
NAMED_QUERIES = {"category_mix": {"measures": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"}}


def orders_connection():
    """The orders of the examples, as the dbt model builds them (docs/examples/metricflow/models/orders.sql)."""
    connection = duckdb.connect(":memory:")
    sql = (PROJECT / "models" / "orders.sql").read_text(encoding="utf-8").replace("'../data/orders.csv'", "?")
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


@needs_metricflow
class ParityTest(unittest.TestCase):
    """The measures engine and MetricFlow give the same rows."""

    @classmethod
    def setUpClass(cls):
        cls.connection = orders_connection()
        cls.metricflow = MetricFlowEngine(PROJECT / "semantic_manifest.json", cls.connection, params=PARAMS, named_queries=NAMED_QUERIES)
        cls.playground = MeasuresEngine(EXAMPLES / "server" / "engines" / "measures.yaml", cls.connection, named_queries=NAMED_QUERIES)
        data = json.loads((EXAMPLES / "data" / "measures.json").read_text(encoding="utf-8"))
        cls.examples = MeasuresEngine({**data, "table": "orders"}, cls.connection)

    def same(self, engine, spec, row_level_filters=None):
        expected = engine.query(spec, rights=row_level_filters)
        answer = self.metricflow.query(spec, rights=row_level_filters)
        same, where = close(expected["rows"], answer["rows"])
        self.assertTrue(same, f"{json.dumps(spec)}: {where}\nmeasures:   {expected['rows'][:3]}\nmetricflow: {answer['rows'][:3]}")
        # The same columns: names in the same order, formats, the role of each column of a comparison, bin_width
        def described(answer):
            return [(column["name"], column.get("format"), column.get("role"), column.get("of"), column.get("bin_width")) for column in answer["columns"]]
        self.assertEqual(described(expected), described(answer), f"{json.dumps(spec)}: columns")
        self.assertTrue(answer["rows"] or not expected["rows"])
        return answer

    def test_the_names_of_the_two_files_are_in_the_manifest(self):
        dictionary = self.metricflow.dictionary
        for engine in (self.playground, self.examples):
            self.assertLessEqual(set(engine.dictionary["measures"]), set(dictionary["measures"]))
            self.assertLessEqual(set(engine.dictionary["dimensions"]), set(dictionary["dimensions"]))
        self.assertEqual(dictionary["synonyms"]["aov"], "avg_order_value")

    def test_totals(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "net_revenue", "orders", "units", "avg_order_value", "discount_rate"]})
        self.same(self.examples, {"contract": 2, "mode": "semantic", "measures": ["web_revenue", "web_share"]})
        # Nothing found: no revenue, and 0 orders (fill_nulls_with in the dbt project)
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders", "avg_order_value"], "filters": {"country": "Nowhere"}})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders"], "date_range": ["2030-01-01", "2030-12-31"]})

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
            {"country": "O'Brien"},                              # a quote: a value, nothing found
            {"country": "{{ Dimension('order__channel') }}"},   # Jinja: a value too, never rendered
            {"country": "{% raw %}x"},
        ):
            self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["category"], "filters": filters})

    def test_row_level_security(self):
        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
        answer = self.same(self.playground, spec, {"country": ["France", "Germany"]})
        self.assertEqual([row["country"] for row in answer["rows"]], ["France", "Germany"])
        with self.assertRaisesRegex(QueryError, "Access denied"):
            self.metricflow.query(spec, rights={"country": []})

    def test_params_and_options(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["channel"], "params": {"exclude_discounts": True}})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["revenue"], "options": {"exclude_discounts": True}})
        self.same(self.examples, {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "params": {"returning_only": True}})
        with self.assertRaisesRegex(QueryError, "Unknown params"):
            self.metricflow.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "params": {"drop_table": True}}, rights=None)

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
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["order_amount"], "bins": {"order_amount": 100}})
        self.same(self.playground, {"contract": 2, "mode": "semantic", "measures": ["orders", "avg_order_value"], "dimensions": ["order_amount", "channel"], "bins": {"order_amount": 250}, "sort_by": "orders", "limit": 4})

    def test_values_of_a_dimension(self):
        self.same(self.playground, {"contract": 2, "mode": "semantic", "dimensions": ["channel"]})

    def test_named_queries(self):
        self.same(self.playground, {"contract": 2, "mode": "named", "name": "category_mix", "filters": {"country": ["Italy"]}})
        self.assertEqual(self.metricflow.capabilities()["modes"], ["semantic", "named"])
        with self.assertRaisesRegex(QueryError, "Unknown named query"):
            self.metricflow.query({"contract": 2, "mode": "named", "name": "everything"}, rights=None)


@needs_metricflow
class MetricFlowEngineTest(unittest.TestCase):
    """What only the MetricFlow engine does: its capabilities, and what it refuses."""

    @classmethod
    def setUpClass(cls):
        cls.engine = MetricFlowEngine(PROJECT, orders_connection(), params=PARAMS)

    def test_capabilities_come_from_the_manifest(self):
        capabilities = self.engine.capabilities()
        self.assertNotIn("contract", capabilities)  # at the top of the answer, next to capabilities: never inside
        self.assertEqual(capabilities["modes"], ["semantic"])
        self.assertEqual([item["name"] for item in capabilities["comparisons"]], ["yoy", "mom", "prev_period"])
        revenue = next(item for item in capabilities["dictionary"]["measures"] if item["name"] == "revenue")
        self.assertEqual(revenue, {"name": "revenue", "label": "Revenue", "format": "eur", "description": "Revenue of the orders, before discounts.", "synonyms": ["sales", "turnover"]})
        country = next(item for item in capabilities["dictionary"]["dimensions"] if item["name"] == "country")
        self.assertEqual(country["synonyms"], ["market"])
        self.assertNotIn("order_date", [item["name"] for item in capabilities["dictionary"]["dimensions"]])  # the time column is not a dimension
        self.assertEqual(capabilities["params"]["returning_only"], {"type": "boolean", "label": "Returning customers only"})  # never the where
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate({"contract": 2, "capabilities": capabilities})

    def test_answer_answers_capabilities_and_queries(self):
        answers = self.engine.answer({"queries": {
            "c": {"contract": 2, "mode": "capabilities"},
            "q": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["channel"]},
            "x": {"contract": 2, "mode": "semantic", "measures": ["profit"]},
        }}, rights=None)["answers"]
        self.assertIn("dictionary", answers["c"]["capabilities"])
        self.assertEqual(len(answers["q"]["rows"]), 3)
        self.assertEqual(answers["x"], {"contract": 2, "error": "Unknown measures: profit"})
        if jsonschema is not None:
            jsonschema.Draft202012Validator(schema("answer")).validate(answers["q"])

    def test_refusals(self):
        refused = {
            "Only semantic queries": {"contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"]},
            "Unexpected fields": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "where": "1=1"},
            "Unknown measures": {"contract": 2, "mode": "semantic", "measures": ["revenue; drop table orders"]},
            "Unknown dimensions": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["order__country__x"]},
            "Unknown dimension in filters": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "filters": {"discount": 0}},
            "MetricFlow has no attributes": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "attributes": ["country"]},
            # A distinct count cannot be added up from other groups
            "cannot answer a histogram": {"contract": 2, "mode": "semantic", "measures": ["countries"], "dimensions": ["order_amount"], "bins": {"order_amount": 100}},
            "cannot answer this comparison by week": {"contract": 2, "mode": "semantic", "measures": ["countries"], "date_granularity": "week", "period_comparison_method": "yoy", "date_range": ["2026-01-05", "2026-02-01"]},
        }
        for message, spec in refused.items():
            with self.subTest(message), self.assertRaisesRegex(QueryError, message):
                self.engine.query(spec, rights=None)

    def test_a_distinct_count_is_compared_when_the_periods_match(self):
        answer = self.engine.query({"contract": 2, "mode": "semantic", "measures": ["countries"], "date_granularity": "month", "period_comparison_method": "yoy", "date_range": ["2026-01-01", "2026-02-28"]}, rights=None)
        self.assertEqual([row["countries"] for row in answer["rows"]], [5, 5])
        self.assertEqual([row["countries_prev"] for row in answer["rows"]], [None, None])  # no data a year before

    def test_text_literals_never_reach_jinja_or_sql(self):
        from bi_components.metricflow import _text_literal

        self.assertEqual(_text_literal("O'Brien", "DuckDB"), "'O''Brien'")
        self.assertEqual(_text_literal("a{{b", "DuckDB"), "'a{' || '{' || 'b'")
        self.assertNotIn("{{", _text_literal("{{ x }}{%{#", "DuckDB"))
        self.assertEqual(_text_literal("a\\'", "BigQuery"), "'a\\\\'''")
        with self.assertRaises(QueryError):
            _text_literal("a\x00", "DuckDB")

    def test_prompt_text_reads_like_a_file_of_measures(self):
        text = self.engine.prompt_text()
        self.assertIn("- revenue: Revenue, eur. Revenue of the orders, before discounts. Also: sales, turnover.", text)
        self.assertIn("Time column: date.", text)

    def test_dimension_names_can_be_chosen(self):
        engine = MetricFlowEngine(PROJECT, orders_connection(), dimensions={"market": "order__country"})
        self.assertEqual(engine.dictionary["dimensions"], ["market"])
        self.assertEqual(len(engine.query({"contract": 2, "mode": "semantic", "measures": ["orders"], "dimensions": ["market"]}, rights=None)["rows"]), 5)
        with self.assertRaisesRegex(ValueError, "no categorical dimension"):
            MetricFlowEngine(PROJECT, orders_connection(), dimensions={"x": "order__nothing"})


def by_name(value):
    """A manifest whose lists of named things are in the order of their names: dbt writes them in any order."""
    if isinstance(value, dict):
        return {key: by_name(item) for key, item in value.items()}
    if isinstance(value, list):
        items = [by_name(item) for item in value]
        return sorted(items, key=lambda item: item["name"]) if all(isinstance(item, dict) and "name" in item for item in items) else items
    return value


@unittest.skipIf(MetricFlowEngine is None or shutil.which("dbt") is None, "dbt is not installed: pip install dbt-metricflow[dbt-duckdb]")
class DbtProjectTest(unittest.TestCase):
    def test_the_semantic_manifest_is_the_one_dbt_writes(self):
        with tempfile.TemporaryDirectory() as target:
            env = {**os.environ, "DBT_SEND_ANONYMOUS_USAGE_STATS": "false"}
            subprocess.run(["dbt", "parse", "--profiles-dir", ".", "--target-path", target, "--quiet"], cwd=PROJECT, env=env, check=True)
            written = by_name(json.loads(Path(target, "semantic_manifest.json").read_text(encoding="utf-8")))
        committed = by_name(json.loads((PROJECT / "semantic_manifest.json").read_text(encoding="utf-8")))
        self.assertEqual(committed, written, "Run `dbt parse --profiles-dir .` in docs/examples/metricflow and copy target/semantic_manifest.json next to dbt_project.yml")


if __name__ == "__main__":
    unittest.main()
