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

from bi_components import QueryError, duckdb_engine, Measures  # noqa: E402
from bi_components.batch import _answer_batch as answer_batch  # noqa: E402
from bi_components import Engine  # noqa: E402
from bi_components.contract import CONTRACT, _is_capabilities_query as is_capabilities_query, build_capabilities  # noqa: E402

schema = Engine.schema
from bi_components.measures import DuckDBEngine  # noqa: E402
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
    "contract": "1",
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
            if spec.get("metrics") == ["margin"]:
                raise QueryError("Unknown metrics: margin")
            if spec.get("metrics") == ["crash"]:
                raise RuntimeError("the database is down")
            return {"rows": [{"revenue": 1.5, "day": __import__("datetime").date(2026, 1, 1)}], "meta": {"formats": {"revenue": "eur"}}}

        body = {"profile": "emea", "queries": {
            "q1": {"mode": "semantic", "metrics": ["revenue"]},
            "q2": {"mode": "semantic", "metrics": ["margin"]},
            "q3": {"mode": "semantic", "metrics": ["crash"]},
            "q4": {"mode": "capabilities"},
        }}
        validator("query-spec", "batch").validate(body)
        with self.assertLogs("bi_components", "ERROR"):
            answers = answer_batch(body, resolve, capabilities=RETAIL)
        validator("answer", "batch").validate(answers)
        self.assertEqual(answers["answers"]["q2"], {"error": "Unknown metrics: margin"})
        self.assertEqual(answers["answers"]["q4"], {"capabilities": RETAIL})

    @needs_jsonschema
    def test_capabilities_of_files_of_measures_follow_the_schema(self):
        answer = validator("answer")
        for fixture in fixtures("measures"):
            model = Measures.load(fixture["model"])
            for named in (False, True):
                with self.subTest(fixture["name"], named=named):
                    answer.validate({"capabilities": model.capabilities(named=named)})
        answer.validate({"capabilities": build_capabilities(modes=["table"], dialect="duckdb", tables={"orders": ("date", "revenue")})})
        answer.validate({"capabilities": RETAIL})


class CapabilitiesTest(unittest.TestCase):

    def test_capabilities_are_checked(self):
        self.assertEqual(build_capabilities(modes=["semantic", "semantic"]), {"contract": "1", "modes": ["semantic"]})
        self.assertEqual(build_capabilities(**{key: value for key, value in RETAIL.items() if key != "contract"}), RETAIL)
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

        body = {"queries": {"c": {"mode": "capabilities"}}}
        self.assertEqual(answer_batch(body, resolve), {"answers": {"c": {"error": "Unsupported query mode: capabilities"}}})
        self.assertEqual(answer_batch(body, resolve, capabilities=lambda: build_capabilities(modes=["semantic"])), {"answers": {"c": {"capabilities": {"contract": "1", "modes": ["semantic"]}}}})
        self.assertEqual(len(asked), 1)  # answered without `resolve`
        self.assertTrue(is_capabilities_query({"mode": "capabilities"}))
        self.assertFalse(is_capabilities_query("capabilities"))

    def test_several_files_answer_together(self):
        first = Measures.load({"version": 1, "table": "orders", "time_column": "date", "measures": [{"name": "revenue", "sql": "sum(revenue)"}], "dimensions": [{"name": "country"}], "params": {"scope": {"type": "string"}}})
        second = Measures.load({"version": 1, "table": "visits", "measures": [{"name": "sessions", "sql": "count(*)", "label": "Sessions"}], "dimensions": [{"name": "country", "label": "Country of the visit"}]})
        engine = DuckDBEngine.combine(duckdb_engine(first, None), duckdb_engine(second, None, named_queries={"top": {"metrics": ["sessions"]}}))
        answer = engine.query({"mode": "capabilities"})
        self.assertEqual(answer["capabilities"]["modes"], ["semantic", "named"])
        self.assertEqual([item["name"] for item in answer["capabilities"]["dictionary"]["measures"]], ["revenue", "sessions"])
        self.assertEqual(answer["capabilities"]["dictionary"]["dimensions"], [{"name": "country"}])  # the first file wins
        self.assertEqual(len(answer["capabilities"]["comparisons"]), 3)
        self.assertEqual(answer["capabilities"]["params"], {"scope": {"type": "string"}})


if __name__ == "__main__":
    unittest.main()
