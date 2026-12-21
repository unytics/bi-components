"""The cases shared with the JavaScript: tests/fixtures/*.json, at the root of the repository.

    python3 -m unittest discover python/tests

The same files are read by tests/sql_compiler.test.mjs, tests/host_bridge.test.mjs, tests/query_spec.test.mjs,
tests/measures.test.mjs, tests/format.test.mjs and tests/events.test.mjs.
A case is a call and what it gives: a value, or `error`, the whole message it is refused with. A case added
for one language fails in the other until it is ported.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, answer, batch, measures, spec as spec_module, sql  # noqa: E402
from bi_components.errors import MeasuresError  # noqa: E402

FIXTURES = HERE.parents[1] / "tests" / "fixtures"


def fixtures(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


class FixturesTest(unittest.TestCase):

    def check(self, fixture: dict, run, expected):
        with self.subTest(fixture["name"]):
            if "error" in fixture:
                with self.assertRaises(QueryError) as refused:
                    run()
                self.assertEqual(str(refused.exception), fixture["error"])
            else:
                self.assertEqual(run(), expected)

    def test_compile_sql(self):
        for fixture in fixtures("compile_sql"):
            self.check(fixture, lambda: sql.compile_sql(fixture["spec"], **fixture.get("options", {})), fixture.get("sql"))
            if "columns" in fixture:  # the columns of its answer, read from the same query (columnsFor in JavaScript)
                with self.subTest(fixture["name"], columns=True):
                    self.assertEqual(answer.columns_for(fixture["spec"]), fixture["columns"])

    def test_expressions(self):
        for fixture in fixtures("expressions"):
            if fixture["check"] == "validate_expression":
                run = lambda: sql.check_expression(fixture["expression"], fixture.get("columns", []))  # noqa: E731
            else:
                run = lambda: sql.check_expression(fixture["expression"])  # noqa: E731 - check_expression: without columns
            self.check(fixture, run, fixture["expression"])  # an accepted expression is returned as it is

    def test_table_specs(self):
        for fixture in fixtures("table_spec"):
            if fixture["check"] == "validate_table_spec":
                run = lambda: sql.check_table_spec(fixture["spec"], fixture["tables"])  # noqa: E731
            else:
                run = lambda: sql.check_table_spec(fixture["spec"])  # noqa: E731 - check_table_spec: without tables
            self.check(fixture, run, fixture["spec"])

    def test_applicable_filters(self):
        for fixture in fixtures("applicable_filters"):
            self.check(fixture, lambda: sql._applicable_filters(fixture["filters"], fixture["columns"]), fixture["result"])

    def test_sanitize_spec(self):
        for fixture in fixtures("validate_spec"):
            # In JavaScript a named query gets the selection the Host holds, and none when the Host holds none.
            # `state={}` says the same here (without `state`, Python keeps the selection sent with the name).
            config = {"state": {}, **fixture.get("config", {})}
            self.check(fixture, lambda: spec_module.sanitize_spec(fixture["raw"], **config), fixture.get("spec"))

    def test_filters(self):
        for fixture in fixtures("filters"):
            run = {
                "sanitize_filters": lambda: spec_module._sanitize_filters(fixture["filters"]),
                "sanitize_date_range": lambda: spec_module._sanitize_date_range(fixture["date_range"]),
                "restrict_filters": lambda: spec_module.restrict_filters(fixture["filters"], fixture["row_level_filters"]),
            }[fixture["function"]]
            self.check(fixture, run, fixture.get("result"))

    def test_query_spec(self):
        for fixture in fixtures("query_spec"):
            run = sql._split_alias if fixture["function"] == "split_alias" else sql._is_aggregate
            self.check(fixture, lambda: run(fixture["text"]), fixture["result"])

    def test_measures(self):
        # The dictionary, the text and the capabilities of a file of measures, as src/measures.js writes them
        for fixture in fixtures("measures"):
            with self.subTest(fixture["name"]):
                model = measures.Measures.load(fixture["model"])
                self.assertEqual(model.dictionary, fixture["dictionary"])
                self.assertEqual(model.prompt_text(), fixture["text"])
                self.assertEqual(model.capabilities(), fixture["capabilities"])

    def test_formats(self):
        # The currencies of src/format.js, and the format of a measure in a file of measures
        data = json.loads((FIXTURES / "formats.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(measures.CURRENCIES), sorted(data["currencies"]))
        model = lambda fmt: {"contract": 2, "table": "orders", "measures": [{"name": "revenue", "sql": "sum(revenue)", "format": fmt}]}  # noqa: E731
        for fmt in data["measure_formats"]["valid"]:
            with self.subTest(fmt):
                measures.Measures.load(model(fmt))
        for fmt in data["measure_formats"]["invalid"]:
            with self.subTest(fmt), self.assertRaisesRegex(MeasuresError, "is not eur, pct, int, dec, a currency"):
                measures.Measures.load(model(fmt))
        self.assertEqual(measures._currency_of("Currency : usd"), "USD")
        self.assertIsNone(measures._currency_of("currency:XYZ"))

    def test_events(self):
        # What an event says of a query (`describeQuery` of src/events.js): its names, never its values
        for fixture in fixtures("events"):
            with self.subTest(fixture["name"]):
                self.assertEqual(batch._describe_query(fixture["spec"]), fixture["event"])

    def test_every_file_is_read(self):
        # conversation.json: python/tests/test_prompt.py; validate_dashboard.json: python/tests/test_validate.py;
        # cube_answers.json and cube_cases.json: python/tests/test_cube.py; comparison_ranges.json: test_comparisons.py;
        # engine_layer.json: test_engine_layer.py; cube_playground.json: docs/examples/server/tests/test_playground.py;
        # views.json: test_views.py; frozen_keys.json: test_outputs.py; markdown.json: test_markdown.py;
        # definition_shape.json: test_definition_shape.py; outlines.json: test_store.py and tests/chat_bricks.test.mjs
        read = {"outlines", "definition_shape", "markdown", "frozen_keys", "views", "cube_playground", "conversation", "validate_dashboard", "cube_answers", "cube_cases", "comparison_ranges", "engine_layer", "compile_sql", "expressions", "table_spec", "applicable_filters", "validate_spec", "filters", "query_spec", "measures", "formats", "events"}
        self.assertEqual({path.stem for path in FIXTURES.glob("*.json")}, read)


if __name__ == "__main__":
    unittest.main()
