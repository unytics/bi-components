"""docs/examples/streamlit-basic/events_to_cases.py: logged events -> evaluation cases.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "docs" / "examples" / "streamlit-basic" / "events_to_cases.py"
spec = importlib.util.spec_from_file_location("events_to_cases", SCRIPT)
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)

DICTIONARY = {"metrics": ["revenue", "orders"], "dimensions": ["country", "channel"]}


def event(type_, session="s1", dashboard="d1", **fields):
    return {"type": type_, "time": "2026-12-08T09:00:00.000Z", "session": session, "dashboard": dashboard, **fields}


class AnonymiseTest(unittest.TestCase):

    def test_names_emails_codes_amounts_and_dates_are_replaced(self):
        names = ["Lyon Part-Dieu", "Lyon", "Martin Dupont"]
        cases = {
            "Revenue of store M001 in Lyon Part-Dieu since 2026-01-01?": "Revenue of store <code> in <name> since <date>?",
            "Why did Martin Dupont (martin.dupont@example.com) sell 12 480,50 € less than Lyon?": "Why did <name> (<email>) sell <amount> less than <name>?",
            "Stores above $1,200 in FR-0042 on 03/11/2026": "Stores above <amount> in <code> on <date>",
            "Top 10 countries by revenue in 2026": "Top 10 countries by revenue in 2026",
        }
        for question, expected in cases.items():
            with self.subTest(question):
                self.assertEqual(script.anonymise(question, names), expected)


class CasesTest(unittest.TestCase):

    def events(self):
        question = "Revenue by country for store M001 vs last year"
        return [
            event("dashboard", question=question, html="<bar-chart></bar-chart>", dictionary=DICTIONARY),
            event("load", html_length=120),
            event("query", mode="semantic", measures=[], dimensions=["channel"], row_count=3, duration_ms=4),  # values of a filter
            event("query", mode="semantic", measures=["revenue"], dimensions=[], compare="yoy", date_range=["2026-06-01", "2026-11-29"], row_count=1, duration_ms=8),
            event("query", mode="semantic", measures=["revenue", "orders"], dimensions=["country"], date_range=["2026-06-01", "2026-11-29"], row_count=5, duration_ms=9),
            event("query", mode="semantic", measures=["revenue"], granularity="month", compare="yoy", date_range=["2026-06-01", "2026-11-29"], dimensions=[], row_count=6, duration_ms=9),
            event("first_figure", duration_ms=300),
            # The same question in another visit: the same case
            event("dashboard", session="s2", question=question, dictionary=DICTIONARY),
            event("query", session="s2", mode="semantic", measures=["revenue", "orders"], dimensions=["country"], compare="yoy", granularity="month", date_range=["2026-06-01", "2026-11-29"], row_count=5),
            # A view with a refused query: no case
            event("dashboard", session="s3", question="Margin by store", dictionary=DICTIONARY),
            event("query_refused", session="s3", mode="semantic", measures=["margin"], dimensions=["store"], refused_by="engine", error="Unknown metrics: margin"),
            # A view never shown: no case
            event("dashboard", session="s4", question="Orders by channel", dictionary=DICTIONARY),
        ]

    def test_one_case_per_question_with_what_the_dashboard_asked(self):
        found = script.cases(self.events())
        self.assertEqual(found, [{
            "question": "Revenue by country for store <code> vs last year",
            "dictionary": DICTIONARY,
            "expected": {"measures": ["revenue", "orders"], "dimensions": ["country"], "compare": "yoy",
                         "period": {"date_range": ["2026-06-01", "2026-11-29"], "granularity": "month"}},
        }])

    def test_the_command_writes_one_file_per_case(self):
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / "events.jsonl"
            log.write_text("starting\n" + "\n".join(json.dumps(item) for item in self.events()) + "\n", encoding="utf-8")
            dictionary = Path(folder) / "dictionary.json"
            dictionary.write_text(json.dumps({"metrics": ["revenue"]}), encoding="utf-8")
            self.assertEqual(script.main([str(log), str(Path(folder) / "cases"), "--dictionary", str(dictionary)]), 0)
            written = sorted((Path(folder) / "cases").glob("*.json"))
            self.assertEqual([path.name for path in written], ["case-001.json"])
            case = json.loads(written[0].read_text(encoding="utf-8"))
            self.assertEqual(case["dictionary"], {"metrics": ["revenue"]})
            self.assertEqual(list(case), ["question", "dictionary", "expected"])


if __name__ == "__main__":
    unittest.main()
