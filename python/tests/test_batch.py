"""`Engine.answer` and what it is made of (`_answer_batch`, `_answer_queries`: its limits), and the example of
python/README.md run as it is written.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import ast
import contextlib
import datetime
import io
import json
import re
import sys
import unittest
import uuid
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Engine, Limits, QueryError  # noqa: E402
from bi_components.batch import _answer_batch as answer_batch, _answer_queries as answer_queries, _plain as plain  # noqa: E402
from bi_components.contract import build_capabilities  # noqa: E402
from bi_components.spec import restrict_filters, sanitize_spec  # noqa: E402
from bi_components.answer import columns_for  # noqa: E402
from bi_components.sql import compile_sql  # noqa: E402

TABLE = {"contract": 2, "mode": "table", "table": "sales", "measures": ["sum(revenue)"], "dimensions": ["region"]}


class AnswerBatchTest(unittest.TestCase):

    def test_a_body_or_its_queries(self):
        resolve = lambda spec: {"columns": [{"name": "asked", "format": "int"}], "rows": [{"asked": spec}], "meta": {"certified": True}}  # noqa: E731
        expected = {"answers": {
            "q1": {"contract": 2, "columns": [{"name": "asked", "format": "int"}], "rows": [{"asked": 1}], "meta": {"certified": True}},
            "q2": {"contract": 2, "columns": [{"name": "asked", "format": "int"}], "rows": [{"asked": "top"}], "meta": {"certified": True}},
        }}
        self.assertEqual(answer_batch({"profile": "emea", "queries": {"q1": 1, "q2": "top"}}, resolve), expected)
        self.assertEqual(answer_batch({"q1": 1, "q2": "top"}, resolve), expected)
        self.assertEqual(answer_batch({"queries": {}}, resolve), {"answers": {}})

    def test_rows_alone_and_missing_meta(self):
        # The rows alone get the columns of their query (columns_for), or of a named query the keys of its rows
        semantic = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "date_granularity": "month"}
        rows = [{"date": "2026-01-01", "country": "France", "revenue": 1}]
        self.assertEqual(answer_batch({"a": semantic}, lambda spec: rows), {"answers": {"a": {"contract": 2, "columns": columns_for(semantic), "rows": rows, "meta": {}}}})
        self.assertEqual(columns_for(semantic), [{"name": "date"}, {"name": "country"}, {"name": "revenue"}])
        self.assertEqual(answer_batch({"a": {**TABLE, "bins": {"region": 10}}}, lambda spec: [])["answers"]["a"]["columns"], [{"name": "region", "bin_width": 10}, {"name": "sum(revenue)"}])
        self.assertEqual(answer_batch({"a": "top"}, lambda spec: [{"x": 1}, {"x": 2, "y": 3}]), {"answers": {"a": {"contract": 2, "columns": [{"name": "x"}, {"name": "y"}], "rows": [{"x": 1}, {"x": 2, "y": 3}], "meta": {}}}})
        self.assertEqual(answer_batch({"a": 1}, lambda spec: {"contract": 2, "columns": [{"name": "x"}], "rows": ({"x": 1},)}), {"answers": {"a": {"contract": 2, "columns": [{"name": "x"}], "rows": [{"x": 1}], "meta": {}}}})
        self.assertEqual(answer_batch({"a": 1}, lambda spec: None), {"answers": {"a": {"contract": 2, "columns": [], "rows": [], "meta": {}}}})

    def test_rows_alone_of_a_comparison(self):
        # The previous value alone: no variation column, the components compute it; the variation too: its column
        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "period_comparison_method": "yoy"}
        previous = [{"country": "France", "revenue": 110, "revenue_prev": 100}]
        self.assertEqual(answer_batch({"a": spec}, lambda spec: previous)["answers"]["a"],
                         {"contract": 2, "columns": [{"name": "country"}, {"name": "revenue"}, {"name": "revenue_prev", "role": "previous", "of": "revenue"}],
                          "rows": previous, "meta": {}})
        both = [{"country": "France", "revenue": 110, "revenue_prev": 100, "revenue_variation": 0.08}]
        self.assertEqual(answer_batch({"a": spec}, lambda spec: both)["answers"]["a"]["columns"][-1],
                         {"name": "revenue_variation", "role": "variation", "of": "revenue"})

    def test_an_answer_that_does_not_describe_its_rows_is_refused(self):
        """A dict without `columns` (an engine of contract 1, or one that forgot them) is refused with the message of
        check_answer, and logged: never sent as it is, never read with columns guessed from its rows."""
        semantic = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
        for result, message in (
            ({"rows": [{"country": "France", "revenue": 1}], "meta": {}}, 'The answer has no columns: contract 2 describes each column of the rows in "columns"'),
            ({"columns": [{"name": "revenue"}], "rows": []}, 'The answer does not describe country in "columns": each name of the query has a column.'),
            ({"columns": columns_for(semantic), "rows": [], "meta": {"formats": {"revenue": "eur"}}}, 'meta.formats is contract 1: write it as "format" on the column revenue (contract 2).'),
            ({"columns": columns_for(semantic), "rows": [{"country": "France", "revenue": 1, "margin": 2}]}, 'The rows hold margin, which "columns" does not describe'),
        ):
            events = []
            with self.subTest(result=result), self.assertLogs("bi_components", level="ERROR") as logs:
                answer = answer_batch({"a": semantic}, lambda spec, result=result: result, on_event=events.append)["answers"]["a"]
                self.assertEqual(set(answer), {"contract", "error"})
                self.assertTrue(answer["error"].startswith(message), answer["error"])
                self.assertIn("The answer of a query is refused", "\n".join(logs.output))
                self.assertEqual([(event["type"], event["exception"]) for event in events], [("query_refused", "columns")])

    def test_one_refused_query_does_not_fail_the_others(self):
        def resolve(spec):
            if spec == "refused":
                raise QueryError("Access denied: no access to any region")
            if spec == "invalid":
                raise QueryError("Unknown measure: salary")
            if spec == "not a refusal":  # a ValueError of the engine is not written to be shown
                raise ValueError("invalid literal for int() with base 10: 'db-internal-7'")
            return {"columns": [{"name": "ok"}], "rows": [{"ok": True}]}
        with self.assertLogs("bi_components", level="ERROR"):
            answers = answer_batch({"a": "refused", "b": "fine", "c": "invalid", "d": "not a refusal"}, resolve)["answers"]
        self.assertEqual(answers["a"], {"contract": 2, "error": "Access denied: no access to any region"})
        self.assertEqual(answers["b"], {"contract": 2, "columns": [{"name": "ok"}], "rows": [{"ok": True}], "meta": {}})
        self.assertEqual(answers["c"], {"contract": 2, "error": "Unknown measure: salary"})
        self.assertEqual(answers["d"], {"contract": 2, "error": "Query failed"})

    def test_the_detail_of_any_other_error_goes_to_the_log_never_to_the_browser(self):
        def resolve(spec):
            raise RuntimeError("connection to db-internal-7:5432 refused, password=hunter2")
        with self.assertLogs("bi_components", level="ERROR") as logs:
            answers = answer_batch({"a": TABLE, "b": TABLE}, resolve)
        self.assertEqual(answers, {"answers": {"a": {"contract": 2, "error": "Query failed"}, "b": {"contract": 2, "error": "Query failed"}}})
        self.assertNotIn("hunter2", json.dumps(answers))
        self.assertIn("hunter2", "\n".join(logs.output))
        with self.assertLogs("bi_components", level="ERROR"):
            self.assertEqual(answer_batch({"a": 1}, lambda spec: {"contract": 2, "rows": 42})["answers"]["a"], {"contract": 2, "error": "Query failed"})

    def test_on_event_for_each_query_answered_or_refused_without_its_rows(self):
        secret = "Store Lyon-Part-Dieu"

        def resolve(spec):
            if spec["measures"] == ["margin"]:
                raise QueryError("Unknown measures: margin")
            if spec["measures"] == ["broken"]:
                raise RuntimeError("password=hunter2")
            spec["filters"] = {"region": ["changed by resolve"]}  # the event describes the query as the page sent it
            return {"columns": columns_for({"measures": ["revenue"], "dimensions": ["store"], "period_comparison_method": "yoy"}),
                    "rows": [{"store": secret, "revenue": 4812.5}, {"store": "Nice", "revenue": 1}], "meta": {}}

        events = []
        semantic = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["store"], "filters": {"store_code": ["M001"]},
                    "date_range": ["2026-01-01", "2026-03-31"], "period_comparison_method": "yoy"}
        with self.assertLogs("bi_components", level="ERROR"):
            answers = answer_batch({"queries": {
                "a": semantic,
                "b": {"contract": 2, "mode": "semantic", "measures": ["margin"]},
                "c": {"contract": 2, "mode": "semantic", "measures": ["broken"]},
            }}, resolve, on_event=events.append)["answers"]
        self.assertEqual(answers["a"]["rows"][0]["store"], secret)
        for event in events:
            self.assertRegex(event.pop("time"), r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
            self.assertIsInstance(event.pop("duration_ms"), int)
        self.assertEqual(events, [
            {"type": "query", "mode": "semantic", "measures": ["revenue"], "dimensions": ["store"], "filters": ["store_code"],
             "compare": "yoy", "date_range": ["2026-01-01", "2026-03-31"], "row_count": 2},
            {"type": "query_refused", "mode": "semantic", "measures": ["margin"], "dimensions": [], "refused_by": "engine", "error": "Unknown measures: margin"},
            {"type": "query_refused", "mode": "semantic", "measures": ["broken"], "dimensions": [], "refused_by": "engine", "error": "Query failed", "exception": "RuntimeError"},
        ])
        logged = json.dumps(events)
        for value in (secret, "M001", "4812", "hunter2"):
            self.assertNotIn(value, logged)

    def test_an_on_event_that_raises_never_breaks_the_answers(self):
        def on_event(event):
            raise OSError("disk full")
        with self.assertLogs("bi_components", level="ERROR") as logs:
            answers = answer_batch({"a": {"contract": 2, "mode": "semantic", "measures": ["revenue"]}}, lambda spec: [{"revenue": 1}], on_event=on_event)
        self.assertEqual(answers, {"answers": {"a": {"contract": 2, "columns": [{"name": "revenue"}], "rows": [{"revenue": 1}], "meta": {}}}})
        self.assertIn("on_event failed", "\n".join(logs.output))

    def test_every_answer_says_its_contract_and_a_query_of_another_is_refused(self):
        # Checked before `resolve`, which may read the query itself; the answer says the contract of this server
        seen = []
        resolve = lambda spec: seen.append(spec) or {"columns": [{"name": "x"}], "rows": [{"x": 1}]}  # noqa: E731
        answers = answer_batch({"a": {"contract": 2}, "b": {"contract": 1}, "c": {"mode": "semantic"}, "d": {"contract": "2"}, "e": {"contract": True}}, resolve)["answers"]
        self.assertEqual(answers["a"], {"contract": 2, "columns": [{"name": "x"}], "rows": [{"x": 1}], "meta": {}})
        self.assertEqual(answers["b"], {"contract": 2, "error": "This query is of contract 1: this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine."})
        self.assertEqual(answers["c"], {"contract": 2, "error": "This query has no contract: this engine answers contract 2. Load a version of BI Components that sends contract 2."})
        self.assertIn('This query is of contract "2":', answers["d"]["error"])
        self.assertIn("This query is of contract true:", answers["e"]["error"])
        self.assertEqual(seen, [{"contract": 2}])
        # An engine that answers another contract: never read as this one
        with self.assertLogs("bi_components", level="ERROR") as logs:
            other = answer_batch({"a": {"contract": 2}}, lambda spec: {"contract": 1, "rows": []})["answers"]
        self.assertEqual(other, {"a": {"contract": 2, "error": "Query failed"}})
        self.assertIn("The engine answered contract 1, this server answers contract 2", "\n".join(logs.output))

    def test_what_is_not_a_batch_is_refused_as_a_whole(self):
        for body in (None, "select 1", [TABLE], {"queries": "select 1"}, {"queries": [TABLE]}, {"queries": None}):
            with self.subTest(body=body), self.assertRaisesRegex(QueryError, "A batch is"):
                answer_batch(body, lambda spec: {"rows": []})
        many = {str(index): TABLE for index in range(101)}
        with self.assertRaisesRegex(QueryError, "A batch is at most 100 queries"):
            answer_batch(many, lambda spec: {"rows": []})
        self.assertEqual(len(answer_batch(many, lambda spec: {"contract": 2, "rows": []}, max_queries=200)["answers"]), 101)
        self.assertIsInstance(QueryError("x"), ValueError)

    def test_values_are_made_plain_for_json(self):
        row = {
            "day": datetime.date(2026, 1, 5), "at": datetime.datetime(2026, 1, 5, 12, 30), "time": datetime.time(8, 0),
            "amount": Decimal("12.50"), "ratio": float("nan"), "infinite": float("inf"), "id": uuid.UUID(int=1),
            "tags": ("a", Decimal("1")), "nested": {"day": datetime.date(2026, 1, 5)}, "text": "x", "flag": True, "count": 3, "none": None,
            "duration": datetime.timedelta(minutes=2),
        }
        answer = answer_batch({"a": 1}, lambda spec: {"columns": [{"name": name} for name in row], "rows": [row], "meta": {"until": datetime.date(2026, 1, 31)}})["answers"]["a"]
        self.assertEqual(answer["rows"], [{
            "day": "2026-01-05", "at": "2026-01-05T12:30:00", "time": "08:00:00", "amount": 12.5, "ratio": None, "infinite": None,
            "id": "00000000-0000-0000-0000-000000000001", "tags": ["a", 1.0], "nested": {"day": "2026-01-05"}, "text": "x", "flag": True,
            "count": 3, "none": None, "duration": 120.0,
        }])
        self.assertEqual(answer["meta"], {"until": "2026-01-31"})
        json.dumps(answer, allow_nan=False)  # what a browser accepts
        self.assertEqual(plain(Decimal("3")), 3.0)


class AnswerQueriesTest(unittest.TestCase):
    """The limits of a page: the rows and the size of each answer, the size of the batch, the number of queries."""

    @staticmethod
    def rows(count, width=1):
        return lambda spec: {"columns": [{"name": "label"}, {"name": "value"}], "rows": [{"label": "x" * width, "value": index} for index in range(count)], "meta": {"certified": True}}

    def test_the_defaults(self):
        self.assertEqual(Limits(), Limits(max_rows=2000, max_bytes=256 * 1024, max_batch_bytes=1024 * 1024, max_queries=100))

    def test_each_answer_has_the_time_of_the_batch_to_the_second(self):
        answers = answer_queries({"a": {"contract": 2}, "b": {"contract": 2}}, self.rows(2))
        self.assertRegex(answers["a"]["meta"]["computed_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(answers["a"]["meta"]["computed_at"], answers["b"]["meta"]["computed_at"])
        self.assertTrue(answers["a"]["meta"]["certified"])

    def test_an_answer_of_too_many_rows_or_bytes_is_refused_and_not_the_others(self):
        limits = Limits(max_rows=3, max_bytes=300)
        self.assertIn("more than 3 rows", answer_queries({"a": {"contract": 2}}, self.rows(4), limits=limits)["a"]["error"])
        self.assertEqual(len(answer_queries({"a": {"contract": 2}}, self.rows(3), limits=limits)["a"]["rows"]), 3)
        self.assertIn("more than 0 KB", answer_queries({"a": {"contract": 2}}, self.rows(3, width=200), limits=limits)["a"]["error"])

    def test_the_batch_past_its_size_is_refused_answer_by_answer(self):
        one = len(json.dumps(answer_queries({"a": {"contract": 2}}, self.rows(10))["a"], ensure_ascii=False))
        answers = answer_queries({"a": {"contract": 2}, "b": {"contract": 2}, "c": {"contract": 2}}, self.rows(10), limits=Limits(max_batch_bytes=2 * one + 10))
        self.assertIn("rows", answers["a"])
        self.assertIn("rows", answers["b"])
        self.assertIn("answers of this batch are more than", answers["c"]["error"])

    def test_a_batch_that_is_not_one_is_a_value_error(self):
        for queries in ([], "no", {str(index): {"contract": 2} for index in range(4)}):
            with self.subTest(queries=queries), self.assertRaises(ValueError):
                answer_queries(queries, self.rows(1), limits=Limits(max_queries=3))

    def test_a_refusal_stays_the_answer_of_its_query(self):
        def resolve(spec):
            if spec.get("measures") == ["salary"]:
                raise QueryError("Unknown measures: salary")
            return {"columns": [], "rows": [], "meta": {}}
        answers = answer_queries({"a": {"contract": 2, "measures": ["salary"]}, "b": {"contract": 2}}, resolve)
        self.assertEqual(answers["a"], {"contract": 2, "error": "Unknown measures: salary"})
        self.assertEqual(answers["b"]["rows"], [])


class Echo(Engine):
    """An engine of the test: each query answered with the rights it was asked with."""

    def capabilities(self):
        return build_capabilities(modes=["semantic"])

    def query(self, spec, *, rights, options=None):
        if spec == "refused":
            raise QueryError("Refused")
        return {"columns": [{"name": "rights"}], "rows": [{"rights": rights}], "meta": {}}


class EngineAnswerTest(unittest.TestCase):
    """`Engine.answer`: the batch, the rights of the viewer, the capabilities, the limits."""

    def test_each_query_with_the_rights_of_the_viewer(self):
        answers = Echo().answer({"queries": {"a": {"contract": 2}, "b": "refused"}}, rights={"region": ["Bretagne"]})["answers"]
        self.assertEqual(answers["a"]["rows"], [{"rights": {"region": ["Bretagne"]}}])
        self.assertRegex(answers["a"]["meta"]["computed_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(answers["b"], {"contract": 2, "error": "Refused"})

    def test_capabilities_are_answered_by_the_engine(self):
        answers = Echo().answer({"c": {"contract": 2, "mode": "capabilities"}}, rights=None)["answers"]
        self.assertEqual(answers, {"c": {"contract": 2, "capabilities": {"modes": ["semantic"]}}})

    def test_the_limits_and_what_is_not_a_batch(self):
        self.assertIn("error", Echo().answer({"a": {"contract": 2}}, rights=None, limits=Limits(max_rows=0))["answers"]["a"])
        for body in ([], "no", {"queries": {str(index): {"contract": 2} for index in range(4)}}):
            with self.subTest(body=body), self.assertRaises(QueryError):
                Echo().answer(body, rights=None, limits=Limits(max_queries=3))
        many = {str(index): {"contract": 2} for index in range(150)}
        self.assertEqual(len(Echo().answer(many, rights=None, limits=Limits(max_queries=None))["answers"]), 150)


class GoalTest(unittest.TestCase):
    """The example of the brief and of the guide: validate, restrict, compile, run against DuckDB."""

    def test_the_three_calls_against_duckdb(self):
        try:
            import duckdb
        except ImportError:
            self.skipTest("DuckDB is not installed")
        db = duckdb.connect()
        db.execute("create table sales as select * from (values (date '2026-01-05', 'Bretagne', 120.0), (date '2026-01-06', 'Normandie', 80.0), (date '2026-02-01', 'Corse', 50.0)) t(date, region, revenue)")

        def run(sql):
            cursor = db.cursor().execute(sql)
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]

        def resolve(spec):
            spec = sanitize_spec(spec, max_limit=5000)
            spec["filters"] = restrict_filters(spec["filters"], {"region": ["Bretagne", "Normandie"]})
            sql = compile_sql(spec, tables={"sales": ["date", "region", "revenue"]}, date_columns={"sales": "date"})
            return {"columns": columns_for(spec), "rows": run(sql), "meta": {}}

        body = {"queries": {
            "by_region": {**TABLE, "sort_by": "sum(revenue)"},
            "by_day": {"contract": 2, "mode": "table", "table": "sales", "measures": ["sum(revenue)"], "dimensions": ["date"], "date_range": ["2026-01-06", "2026-12-31"]},
            "one_region": {**TABLE, "filters": {"region": "Bretagne"}},
            "other_region": {**TABLE, "filters": {"region": "Corse"}},
            "other_table": {**TABLE, "table": "users"},
            "sub_query": {**TABLE, "measures": ["(select count(*) from users)"]},
            "too_many_rows": {**TABLE, "limit": 5001},
            "semantic": {"contract": 2, "mode": "semantic", "measures": ["revenue"]},
        }}
        answers = answer_batch(body, resolve)["answers"]
        self.assertEqual(answers["by_region"]["rows"], [{"region": "Bretagne", "sum(revenue)": 120.0}, {"region": "Normandie", "sum(revenue)": 80.0}])
        self.assertEqual(answers["by_day"]["rows"], [{"date": "2026-01-06", "sum(revenue)": 80.0}])  # a date, as ISO text
        self.assertEqual(answers["one_region"]["rows"], [{"region": "Bretagne", "sum(revenue)": 120.0}])
        self.assertEqual(answers["other_region"], {"contract": 2, "error": "Access denied: no access to the requested region"})
        self.assertEqual(answers["other_table"], {"contract": 2, "error": "Unknown table: users"})
        self.assertEqual(answers["sub_query"], {"contract": 2, "error": 'Forbidden keyword "select" in expression: (select count(*) from users)'})
        self.assertEqual(answers["too_many_rows"], {"contract": 2, "error": "Invalid limit"})
        self.assertEqual(answers["semantic"], {"contract": 2, "error": 'compileSQL only accepts a QuerySpec with mode "table"'})

    def test_the_fastapi_example_of_the_readme(self):
        try:
            import duckdb  # noqa: F401
            from fastapi.testclient import TestClient
        except ImportError:
            self.skipTest("FastAPI, httpx or DuckDB is not installed")
        readme = (HERE.parent / "README.md").read_text(encoding="utf-8")
        example = re.search(r"```python\n(import duckdb\nfrom fastapi .*?)```", readme, re.DOTALL)[1]
        self.assertLessEqual(len(example.strip().splitlines()), 30)
        scope: dict = {}
        exec(compile(example, "python/README.md", "exec"), scope)  # noqa: S102 - the example of this repository
        client = TestClient(scope["app"])
        response = client.post("/api/queries", json={"queries": {"q1": {**TABLE, "sort_by": "region", "sort_ascending": True}, "q2": {**TABLE, "table": "users"}}})
        self.assertEqual(response.status_code, 200)
        answers = response.json()["answers"]
        self.assertEqual(set(answers["q1"]["meta"]), {"computed_at"})
        self.assertEqual(answers["q1"]["rows"], [{"region": "Bretagne", "sum(revenue)": 120.0}, {"region": "Normandie", "sum(revenue)": 80.0}])
        self.assertEqual(answers["q2"], {"contract": 2, "error": "Unknown table: users"})
        self.assertEqual(client.post("/api/queries", json={"queries": "select 1"}).status_code, 400)


    def test_the_hello_world_of_the_readme_and_of_the_guide(self):
        try:
            import duckdb  # noqa: F401
        except ImportError:
            self.skipTest("DuckDB is not installed")
        for path in (HERE.parent / "README.md", ROOT / "docs" / "reference" / "python" / "index.md"):
            with self.subTest(path=path.name):
                text = path.read_text(encoding="utf-8")
                example = re.search(r"```python\n(import duckdb\nfrom bi_components import Artifact, MeasuresEngine\n.*?)```", text, re.DOTALL)[1]
                printed = io.StringIO()
                with contextlib.redirect_stdout(printed):
                    exec(compile(example, str(path), "exec"), {})  # noqa: S102 - the example of this repository
                validated, answered = printed.getvalue().splitlines()
                self.assertEqual(validated, "True")
                answers = ast.literal_eval(answered)["answers"]
                self.assertEqual([row["country"] for row in answers["q1"]["rows"]], ["France"])


if __name__ == "__main__":
    unittest.main()
