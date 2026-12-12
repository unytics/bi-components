"""The Markdown reader of <bi-markdown>, in Python (_markdown.py): the trees of tests/fixtures/markdown.json, which
the reader of the library (src/markdown.js) writes, case by case.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import json
import sys
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components._markdown import MAX_CHARS, is_safe_markdown_link, read_markdown  # noqa: E402

FIXTURE = json.loads((HERE.parents[1] / "tests" / "fixtures" / "markdown.json").read_text(encoding="utf-8"))


class MarkdownTest(unittest.TestCase):

    def test_the_trees_of_the_fixture(self):
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                self.assertEqual(read_markdown(case["source"]), case["tree"])

    def test_the_links_of_the_fixture(self):
        for case in FIXTURE["links"]:
            with self.subTest(case["href"]):
                self.assertEqual(is_safe_markdown_link(case["href"]), case["safe"])

    def test_hostile_inputs_are_read_in_linear_time(self):
        for source in ["*" * 1_000_000, "[" * 1_000_000, "[a](" * 200_000, "> " * 500_000, "**a" * 300_000]:
            started = time.perf_counter()
            result = read_markdown(source)
            self.assertLess(time.perf_counter() - started, 5, source[:12])
            self.assertTrue(result["truncated"])
            self.assertLessEqual(MAX_CHARS, 20000)


if __name__ == "__main__":
    unittest.main()
