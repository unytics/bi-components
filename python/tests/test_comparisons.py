"""`bi_components.comparisons`: the period a period is compared with, the cases of
tests/fixtures/comparison_ranges.json, which tests/comparisons.test.mjs runs on src/connectors/comparisons.js."""

from __future__ import annotations

import datetime
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components.comparisons import COMPARISON_METHODS, _aligned_periods, comparison_range, _shift_of  # noqa: E402

FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "comparison_ranges.json").read_text(encoding="utf-8"))


class ComparisonsTest(unittest.TestCase):
    def test_every_case_of_the_shared_fixture(self):
        for case in FIXTURE["cases"]:
            with self.subTest(f"{case['method']} {case['period']}"):
                self.assertEqual(list(comparison_range(case["method"], case["period"])), case["range"])
        self.assertEqual(list(COMPARISON_METHODS), ["yoy", "mom", "prev_period", "yoy_364"])

    def test_dates_come_back_as_dates(self):
        start, end = comparison_range("yoy_364", (datetime.date(2026, 3, 2), datetime.date(2026, 3, 8)))
        self.assertEqual((start, end), (datetime.date(2025, 3, 3), datetime.date(2025, 3, 9)))
        self.assertEqual(start.weekday(), 0)  # a Monday, as 2 March 2026
        self.assertEqual(comparison_range("yoy", ("2024-02-29", "2024-02-29")), ("2023-02-28", "2023-02-28"))

    def test_weeks_and_unknown_methods(self):
        self.assertTrue(_aligned_periods("yoy_364", "week", 28))
        self.assertFalse(_aligned_periods("yoy", "week", 28))
        with self.assertRaisesRegex(ValueError, "Unknown comparison method"):
            _shift_of("comparable_stores")


if __name__ == "__main__":
    unittest.main()
