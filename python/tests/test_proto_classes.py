"""PROTOTYPE (docs/proto/classes-vs-objects.md): components written as classes, read by the package as their objects
are: the file of `bi-components manifest --components` (the validator) and the renderer (`components=`).

    python -m unittest python/tests/test_proto_classes.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact  # noqa: E402

CLASSES = ROOT / "docs/examples/custom-components/classes/index.js"
PAGE = '<script src="bi-components.js"></script>\n{body}'


@unittest.skipUnless(shutil.which("node"), "needs Node")
class ClassesTest(unittest.TestCase):

    def test_the_validator_reads_the_file_of_a_module_of_classes(self):
        result = subprocess.run(["node", str(ROOT / "bin/bi-components.mjs"), "manifest", "--components", str(CLASSES)],
                                capture_output=True, text=True, check=True)
        data = json.loads(result.stdout)
        self.assertEqual(sorted(data["components"]), ["my-choropleth-map", "my-gauge", "my-tile-map"])
        self.assertEqual(data["components"]["my-gauge"]["type"], "echarts")
        report = Artifact(PAGE.format(body='<my-gauge max="3"></my-gauge>')).validate(components=data)
        self.assertTrue(any('needs a "measure" attribute' in item["message"] for item in report["errors"]), report)

    def test_the_renderer_draws_an_echarts_class_from_python(self):
        html = '<my-gauge id="g" measure="revenue" max="250000"></my-gauge><output-png include="#g"></output-png>'
        the_plan = Artifact(html=html).plan(today="2026-12-01", components=[CLASSES])
        answers = the_plan.answers_from(lambda spec: [{"revenue": 174332}])
        result = the_plan.render(answers, now="2026-12-01T07:00:00Z")
        png = [file for file in result.files if file.name.endswith(".png")]
        self.assertTrue(png and png[0].data[:8] == b"\x89PNG\r\n\x1a\n", result.files)


if __name__ == "__main__":
    unittest.main()
