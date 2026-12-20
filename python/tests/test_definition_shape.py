"""The shape of a definition: the same manifest and query, or the same error, as src/definition_shape.js for the cases
of tests/fixtures/definition_shape.json (tests/definition_shape.test.mjs)."""

import json
import unittest
from pathlib import Path

from bi_components._definition_shape import ShapeError, read_shape

FIXTURE = json.loads((Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "definition_shape.json").read_text(encoding="utf-8"))


class DefinitionShapeTest(unittest.TestCase):
    def test_every_case_of_the_fixture(self):
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                if "error" in case:
                    with self.assertRaises(ShapeError) as raised:
                        read_shape(case["definition"], FIXTURE["shared"])
                    self.assertEqual(str(raised.exception), case["error"])
                else:
                    self.assertEqual(read_shape(case["definition"], FIXTURE["shared"]), {"manifest": case["manifest"], "query": case["query"]})


if __name__ == "__main__":
    unittest.main()
