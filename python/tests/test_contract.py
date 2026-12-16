"""The contract as files (schema/*.schema.json) and capabilities, with the Python package.

    uv run --with jsonschema --with pyyaml python -m unittest discover python/tests

The checks against the schemas need `jsonschema`: without it they are skipped, the others run. They are those of
tests/contract.test.mjs, with `sanitize_spec` as the checker; test_measures.py checks every answer of the engine.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine, Measures  # noqa: E402
from bi_components.batch import _answer_batch as answer_batch  # noqa: E402
from bi_components import Engine  # noqa: E402
from bi_components.contract import CONTRACT, _is_capabilities_query as is_capabilities_query, build_capabilities  # noqa: E402

schema = Engine.schema
from bi_components.spec import sanitize_spec  # noqa: E402
from bi_components.spec import _sanitize_filters  # noqa: E402

try:
    import jsonschema
except ImportError:
    jsonschema = None

FIXTURES = HERE.parents[1] / "tests" / "fixtures"
needs_jsonschema = unittest.skipIf(jsonschema is None, "jsonschema is not installed: uv run --with jsonschema ...")


def fixtures(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def validator(name: str, definition: str | None = None):
    document = schema(name)
    if definition:  # one of its definitions, with the others it refers to
        document = {"$schema": document["$schema"], "$defs": document["$defs"], "$ref": f"#/$defs/{definition}"}
    return jsonschema.Draft202012Validator(document)


def accepted_as_written(raw) -> bool:
    """A valid query: `sanitize_spec` accepts it and keeps every field as it was written."""
    if not isinstance(raw, dict):
        return False
    try:
        clean = sanitize_spec(raw, sanitize_params=lambda params: params)
    except QueryError:
        return False
    return all(key in clean and json.dumps(clean[key]) == json.dumps(value) for key, value in raw.items())


RETAIL = {
    "modes": ["semantic", "named"],
    "comparisons": ["yoy", {"name": "comparable_445", "label": "Comparable period (4-4-5 calendar)"}],
    "dialect": "bigquery",
    "dictionary": {"measures": [{"name": "revenue", "format": "eur"}], "dimensions": [{"name": "store"}, {"name": "city", "attribute_of": "store"}]},
    "params": {"calendar": {"type": ["gregorian", "retail_445"]}},
}


class SchemaTest(unittest.TestCase):

    def test_the_schemas_are_versioned_and_carried_by_the_package(self):
        for name in ("query-spec", "answer"):
            document = schema(name)
            self.assertEqual(document["$defs"]["contract"]["const"], CONTRACT)
            self.assertTrue(document["title"].endswith(f"contract {CONTRACT}"))
            self.assertEqual(document, json.loads((HERE.parents[1] / "schema" / f"{name}.schema.json").read_text(encoding="utf-8")))
        with self.assertRaisesRegex(ValueError, "query-spec, answer"):
            schema("dashboard")

    @needs_jsonschema
    def test_the_schemas_are_valid_json_schemas(self):
        for name in ("query-spec", "answer"):
            jsonschema.Draft202012Validator.check_schema(schema(name))

    @needs_jsonschema
    def test_every_query_of_the_shared_fixtures_that_the_checker_accepts_as_written_is_valid(self):
        query = validator("query-spec")
        count = 0
        for fixture in fixtures("validate_spec"):
            for key in ("spec", "raw"):
                if (key == "spec" and "spec" in fixture) or (key == "raw" and accepted_as_written(fixture["raw"])):
                    with self.subTest(fixture=fixture["name"], key=key):
                        query.validate(fixture[key])
                    count += 1
        for name in ("compile_sql", "table_spec"):
            for fixture in fixtures(name):
                if accepted_as_written(fixture["spec"]):
                    with self.subTest(fixture=fixture["name"]):
                        query.validate(fixture["spec"])
                    count += 1
        self.assertGreater(count, 100)

    @needs_jsonschema
    def test_filters_are_accepted_and_refused_as_sanitize_filters_does(self):
        filters = validator("query-spec", "filters")
        for fixture in fixtures("filters"):
            if fixture["function"] != "sanitize_filters":
                continue
            with self.subTest(fixture["name"]):
                try:
                    clean = _sanitize_filters(fixture["filters"])
                except QueryError:
                    self.assertFalse(filters.is_valid(fixture["filters"]))
                    continue
                if clean and json.dumps(clean) == json.dumps(fixture["filters"]):
                    self.assertTrue(filters.is_valid(fixture["filters"]))

    @needs_jsonschema
    def test_answer_batch_follows_the_contract(self):
        def resolve(spec):
            if spec.get("measures") == ["margin"]:
                raise QueryError("Unknown measures: margin")
            if spec.get("measures") == ["crash"]:
                raise RuntimeError("the database is down")
            return {"columns": [{"name": "revenue", "format": "eur"}, {"name": "day"}], "rows": [{"revenue": 1.5, "day": __import__("datetime").date(2026, 1, 1)}], "meta": {}}

        body = {"profile": "emea", "queries": {
            "q1": {"contract": 2, "mode": "semantic", "measures": ["revenue"]},
            "q2": {"contract": 2, "mode": "semantic", "measures": ["margin"]},
            "q3": {"contract": 2, "mode": "semantic", "measures": ["crash"]},
            "q4": {"contract": 2, "mode": "capabilities"},
        }}
        validator("query-spec", "batch").validate(body)
        with self.assertLogs("bi_components", "ERROR"):
            answers = answer_batch(body, resolve, capabilities=RETAIL)
        validator("answer", "batch").validate(answers)
        self.assertEqual(answers["answers"]["q2"], {"contract": 2, "error": "Unknown measures: margin"})
        self.assertEqual(answers["answers"]["q4"], {"contract": 2, "capabilities": RETAIL})
        # Without the contract, an answer is not one: none, another, a text, or still inside the capabilities
        for wrong in ({"rows": []}, {"contract": 1, "rows": []}, {"contract": "2", "rows": []}, {"error": "x"},
                      {"capabilities": RETAIL}, {"contract": 2, "capabilities": {**RETAIL, "contract": 2}}):
            with self.subTest(wrong=wrong):
                self.assertFalse(validator("answer").is_valid(wrong))
        for wrong in ({"mode": "semantic", "measures": ["revenue"]}, {"contract": 1, "mode": "semantic", "measures": ["revenue"]},
                      {"contract": "2", "mode": "capabilities"}, {"mode": "capabilities"}):
            with self.subTest(wrong=wrong):
                self.assertFalse(validator("query-spec").is_valid(wrong))

    @needs_jsonschema
    def test_capabilities_of_files_of_measures_follow_the_schema(self):
        answer = validator("answer")
        for fixture in fixtures("measures"):
            model = Measures.load(fixture["model"])
            for named in (False, True):
                with self.subTest(fixture["name"], named=named):
                    answer.validate({"contract": CONTRACT, "capabilities": model.capabilities(named=named)})
        answer.validate({"contract": CONTRACT, "capabilities": build_capabilities(modes=["table"], dialect="duckdb", tables={"orders": ("date", "revenue")})})
        answer.validate({"contract": CONTRACT, "capabilities": RETAIL})


class CapabilitiesTest(unittest.TestCase):

    def test_capabilities_are_checked(self):
        self.assertEqual(build_capabilities(modes=["semantic", "semantic"]), {"modes": ["semantic"]})
        self.assertEqual(build_capabilities(**RETAIL), RETAIL)
        self.assertEqual(CONTRACT, 2)
        # The contract is at the top of the answer, next to capabilities: never inside
        with self.assertRaisesRegex(TypeError, r'^capabilities: contract is 2 \(this version of BI Components\), not 2 inside capabilities: write "contract": 2 at the top of the answer'):
            build_capabilities(modes=["semantic"], contract=2)
        from bi_components._attributes import check_capabilities
        with self.assertRaisesRegex(TypeError, r'not "2" inside capabilities'):
            check_capabilities({"contract": "2", "modes": ["semantic"]})
        self.assertEqual(build_capabilities(modes=["named"], time_column="date")["time_column"], "date")  # an engine may say more
        for arguments, message in (
            ({"modes": ["sql"]}, "modes is a list of semantic, table, named"),
            ({"modes": "semantic"}, "modes is a list"),
            ({"modes": [], "comparisons": ["a year"]}, '"a year" is not a comparison'),
            ({"modes": [], "comparisons": [{"label": "Comparable"}]}, ".* is not a comparison"),
            ({"modes": [], "dialect": ""}, "dialect is a text"),
            ({"modes": [], "dictionary": {"measures": ["revenue"]}}, "dictionary is"),
            ({"modes": [], "params": {"scope": "text"}}, "params is"),
            ({"modes": [], "tables": {"orders": "date"}}, "tables is"),
        ):
            with self.subTest(arguments), self.assertRaisesRegex(TypeError, f"^capabilities: {message}"):
                build_capabilities(**arguments)

    def test_answer_batch_answers_capabilities_or_passes_them_to_resolve(self):
        asked = []

        def resolve(spec):
            asked.append(spec)
            return sanitize_spec(spec)  # an engine of before: "Unsupported query mode: capabilities"

        body = {"queries": {"c": {"contract": 2, "mode": "capabilities"}}}
        self.assertEqual(answer_batch(body, resolve), {"answers": {"c": {"contract": 2, "error": "Unsupported query mode: capabilities"}}})
        self.assertEqual(answer_batch(body, resolve, capabilities=lambda: build_capabilities(modes=["semantic"])), {"answers": {"c": {"contract": 2, "capabilities": {"modes": ["semantic"]}}}})
        # A query of capabilities of another contract, or of none, is refused before anything
        refused = answer_batch({"queries": {"c": {"contract": 1, "mode": "capabilities"}, "d": {"mode": "capabilities"}}}, resolve, capabilities=lambda: build_capabilities(modes=["semantic"]))["answers"]
        self.assertRegex(refused["c"]["error"], "^This query is of contract 1: this engine answers contract 2")
        self.assertRegex(refused["d"]["error"], "^This query has no contract")
        with self.assertRaisesRegex(QueryError, "^This query is of contract 1"):
            is_capabilities_query({"contract": 1, "mode": "capabilities"})
        self.assertEqual(len(asked), 1)  # answered without `resolve`
        self.assertTrue(is_capabilities_query({"contract": 2, "mode": "capabilities"}))
        self.assertFalse(is_capabilities_query("capabilities"))

    def test_several_files_answer_together(self):
        first = Measures.load({"contract": 2, "table": "orders", "time_column": "date", "measures": [{"name": "revenue", "sql": "sum(revenue)"}], "dimensions": [{"name": "country"}], "params": {"scope": {"type": "string"}}})
        second = Measures.load({"contract": 2, "table": "visits", "measures": [{"name": "sessions", "sql": "count(*)", "label": "Sessions"}], "dimensions": [{"name": "country", "label": "Country of the visit"}]})
        engine = MeasuresEngine.combine(MeasuresEngine(first, None), MeasuresEngine(second, None, named_queries={"top": {"measures": ["sessions"]}}))
        answer = engine.query({"contract": 2, "mode": "capabilities"}, rights=None)
        self.assertEqual(answer["capabilities"]["modes"], ["semantic", "named"])
        self.assertEqual([item["name"] for item in answer["capabilities"]["dictionary"]["measures"]], ["revenue", "sessions"])
        self.assertEqual(answer["capabilities"]["dictionary"]["dimensions"], [{"name": "country"}])  # the first file wins
        self.assertEqual(len(answer["capabilities"]["comparisons"]), 3)
        self.assertEqual(answer["capabilities"]["params"], {"scope": {"type": "string"}})


if __name__ == "__main__":
    unittest.main()
