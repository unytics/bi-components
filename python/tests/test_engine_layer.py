"""`bi_components.engine_layer`: a query of the components as simple queries, and their rows as one answer. The
cases of tests/fixtures/engine_layer.json, which tests/engine_layer.test.mjs runs on src/connectors/engine_layer.js:
both layers plan the same queries and give the same answers."""

from __future__ import annotations

import copy
import datetime
import json
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError  # noqa: E402
from bi_components.engine_layer import EngineLayer, _join_comparison, _regroup, _sort_rows  # noqa: E402

FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "engine_layer.json").read_text(encoding="utf-8"))


def engine_of(case: dict) -> dict:
    return {**FIXTURE["engine"], **case.get("engine", {})}


class EngineLayerTest(unittest.TestCase):
    def close(self, actual, expected, path="answer"):
        """Numbers within rounding, the rest equal, keys in the same order (the columns of a table)."""
        if isinstance(expected, (int, float)) and isinstance(actual, (int, float)) and not isinstance(expected, bool):
            self.assertTrue(math.isclose(actual, expected, rel_tol=1e-9, abs_tol=1e-9), f"{path}: {actual} != {expected}")
        elif isinstance(expected, dict) and isinstance(actual, dict):
            self.assertEqual(list(actual), list(expected), f"{path}: keys")
            for key in expected:
                self.close(actual[key], expected[key], f"{path}.{key}")
        elif isinstance(expected, list) and isinstance(actual, (list, tuple)):
            self.assertEqual(len(actual), len(expected), f"{path}: length")
            for index, (one, other) in enumerate(zip(actual, expected)):
                self.close(one, other, f"{path}[{index}]")
        else:
            self.assertEqual(actual, expected, path)

    def test_every_case_of_the_shared_fixture(self):
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                layer = EngineLayer(**engine_of(case))

                def run():
                    plan = layer.plan(case["spec"])
                    for step in case["steps"]:
                        self.assertEqual(plan["queries"], step["queries"])
                        answer = layer.compose(plan, copy.deepcopy(step["rows"]))
                        if "period" not in answer:
                            return answer
                        self.assertEqual(list(answer["period"]) if answer["period"] else None, step["period"])
                        plan = layer.plan(case["spec"], answer["period"])
                    self.fail("more steps than the fixture has")

                if "error" in case:
                    with self.assertRaisesRegex(QueryError, case["error"]):
                        run()
                else:
                    self.close(run(), case["answer"])

    def test_the_layer_takes_the_keys_of_an_engine(self):
        with self.assertRaisesRegex(TypeError, "not unknown"):
            EngineLayer(**engine_of({}), unknown=1)
        with self.assertRaisesRegex(TypeError, "time_column"):
            EngineLayer(name="x", measures={})

    def test_answer_query_runs_the_queries_of_each_plan_then_composes(self):
        case = next(one for one in FIXTURE["cases"] if len(one["steps"]) == 2 and "answer" in one)
        rows = [rows for step in case["steps"] for rows in step["rows"]]
        asked = []

        def run(query):
            asked.append(query["role"])
            return copy.deepcopy(rows[len(asked) - 1])

        self.close(EngineLayer(**engine_of(case)).answer(case["spec"], run), case["answer"])
        self.assertEqual(asked, ["first_day", "last_day", "rows", "compared"])

    def test_dates_and_datetimes_of_a_warehouse_are_days(self):
        layer = EngineLayer(**engine_of({}))
        spec = {"metrics": ["revenue"], "date_granularity": "month", "period_comparison_method": "yoy",
                "date_range": [datetime.date(2026, 1, 1), datetime.date(2026, 2, 28)]}
        plan = layer.plan(spec)
        self.assertEqual([query["date_range"] for query in plan["queries"]], [["2026-01-01", "2026-02-28"], ["2025-01-01", "2025-02-28"]])
        answer = layer.compose(plan, [[{"date": datetime.datetime(2026, 1, 1), "revenue": 2}], [{"date": datetime.date(2025, 1, 1), "revenue": 1}]])
        self.assertEqual(answer["rows"], [{"date": "2026-01-01", "revenue": 2, "revenue_prev": 1, "revenue_variation": 1.0}])

    def test_rows_grouped_again_joined_with_the_period_before_sorted(self):
        parts = {"revenue": {"add": "sum"}, "orders": {"add": "sum"}, "aov": {"ratio": ["revenue", "orders"]}}
        days = [{"week": "a", "revenue": 10, "orders": 1}, {"week": "a", "revenue": 30, "orders": 3}, {"week": "b", "revenue": 5, "orders": None}]
        rows = _regroup(days, ["week"], ["revenue", "orders"], ["revenue", "aov"], parts)
        self.assertEqual(rows, [{"week": "a", "revenue": 40, "aov": 10.0}, {"week": "b", "revenue": 5, "aov": None}])
        self.assertEqual(_join_comparison(rows, [{"week": "a", "revenue": 20, "aov": 5}], ["week"], ["revenue"]), {"revenue": "revenue_prev"})
        self.assertEqual([(row["revenue_prev"], row["revenue_variation"]) for row in rows], [(20, 1.0), (None, None)])
        self.assertEqual([row["week"] for row in _sort_rows(rows, ["revenue", "week"], False)], ["a", "b"])


if __name__ == "__main__":
    unittest.main()
