"""Components defined outside the library, read from the file of `bi-components manifest --components`.

    python -m unittest python/tests/test_components_file.py

The file is made by Node from the example docs/examples/custom-components (skipped without Node): the validator, the
reference and the verdicts of the outputs read it as they read the manifest of the library.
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
from bi_components._components import read_components, with_components  # noqa: E402
from bi_components.contract import CONTRACT  # noqa: E402
from bi_components.validate import _load_manifest  # noqa: E402

PAGE = '<script src="bi-components.js"></script>\n{body}'


def components_file() -> dict:
    result = subprocess.run(
        ["node", str(ROOT / "bin/bi-components.mjs"), "manifest", "--components", str(ROOT / "docs/examples/custom-components/components/index.js")],
        capture_output=True, text=True, check=True,
    )
    return json.loads(result.stdout)


@unittest.skipUnless(shutil.which("node"), "needs Node")
class ComponentsFileTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = components_file()

    def test_the_file_carries_the_contract_and_each_component(self):
        self.assertEqual(self.data["contract"], CONTRACT)
        self.assertIn("my-choropleth-map", self.data["tags"])
        entry = self.data["components"]["my-choropleth-map"]
        self.assertEqual(entry["type"], "echarts")
        self.assertEqual(set(entry["verdicts"]), {"email", "teams", "slack", "google_chat", "xlsx", "png"})
        self.assertNotIn("bar-chart", self.data["tags"])

    def test_the_validator_checks_its_attributes_and_its_verdicts(self):
        html = PAGE.format(body='<my-choropleth-map by="region"></my-choropleth-map><output-slack></output-slack>')
        without = Artifact(html).validate()
        self.assertTrue(any("is not a component" in item["message"] for item in without["errors"] + without["warnings"]))
        report = Artifact(html).validate(components=self.data)
        messages = [item["message"] for item in report["errors"] + report["warnings"]]
        self.assertTrue(any('needs a "measure" attribute' in message for message in messages), messages)
        self.assertTrue(any("is written as a table of its data in Slack" in message for message in messages), messages)

    def test_a_path_or_its_text_reads_the_same(self):
        text = json.dumps(self.data)
        self.assertEqual(read_components(text), self.data)

    def test_another_contract_or_none_is_refused_with_what_to_do(self):
        for contract in (CONTRACT - 1, None):
            data = {**self.data, "contract": contract}
            if contract is None:
                del data["contract"]
            with self.assertRaises(ValueError) as caught:
                read_components(data)
            self.assertIn("bi-components manifest --components", str(caught.exception))
            self.assertIn(f"contract {CONTRACT}", str(caught.exception))

    def test_a_file_of_an_earlier_version_says_level_and_is_refused(self):
        tag = next(iter(self.data["components"]))
        data = {**self.data, "components": {**self.data["components"], tag: {**self.data["components"][tag], "level": "option"}}}
        with self.assertRaises(ValueError) as caught:
            read_components(data)
        self.assertIn(f"<{tag}> has level, written by an earlier version (type now)", str(caught.exception))

    def test_a_tag_of_the_library_cannot_be_redefined(self):
        data = json.loads(json.dumps(self.data))
        data["tags"]["bar-chart"] = data["tags"].pop("my-choropleth-map")
        data["components"]["bar-chart"] = data["components"].pop("my-choropleth-map")
        with self.assertRaises(ValueError) as caught:
            with_components(_load_manifest(), data)
        self.assertIn("<bar-chart> is a tag of the library", str(caught.exception))

    def test_the_outputs_load_the_module(self):
        html = PAGE.format(body='<source-table name="t" url="t.csv"></source-table>'
                                '<my-target-bars table="t" measure="sum(v)" by="r" target="10"></my-target-bars><output-slack></output-slack>')
        plan = Artifact(html=html).plan(components=[ROOT / "docs/examples/custom-components/components/index.js"])
        self.assertEqual(plan.queries[0].components, ["my-target-bars:1"])
        answers = plan.answers_from(lambda spec: {"columns": [{"name": "r"}, {"name": "sum(v)"}], "rows": [{"r": "a", "sum(v)": 3}], "meta": {}})
        verdicts = plan.render(answers).report["outputs"][0]["verdicts"]
        self.assertEqual([(item["tag"], item["reason"]) for item in verdicts], [("my-target-bars", "is drawn as bars of the share of each target in Slack")])

    def test_the_reference_lists_them(self):
        from bi_components.prompt import _components_reference

        self.assertIn("my-choropleth-map", _components_reference(components=self.data))
        self.assertNotIn("my-choropleth-map", _components_reference())


class BundleManifestTest(unittest.TestCase):
    """The manifest of a bundle of your own (`bi-components bundle`): the file above with `builtins`, the components of
    the library it holds. The validator and the reference know those only."""

    BUNDLE = {"contract": CONTRACT, "library_version": "1.28.0", "builtins": ["score-card"], "tags": {}, "components": {}}

    def test_the_validator_says_what_the_bundle_does_not_hold(self):
        report = Artifact(PAGE.format(body='<score-card measure="revenue"></score-card>\n<bar-chart measure="revenue" by="country"></bar-chart>')).validate(components=self.BUNDLE)
        self.assertEqual([(item["code"], item["tag"]) for item in report["errors"]], [("not-in-bundle", "bar-chart")])
        self.assertIn("import 'bi-components/tags/bar-chart'", report["errors"][0]["message"])

    def test_the_reference_lists_its_components_only(self):
        from bi_components.prompt import _components_reference

        reference = _components_reference(components=self.BUNDLE)
        self.assertIn("\n<score-card>: ", reference)
        self.assertNotIn("\n<bar-chart>: ", reference)
        # How a dashboard defines a component of its own: only for a Host that asks
        self.assertNotIn("## Components of your own", reference)
        self.assertIn("## Components of your own", _components_reference(define=True))
        self.assertIn("data-bi-definition", _components_reference(define=True))

    def test_a_component_the_library_does_not_have_is_refused(self):
        with self.assertRaisesRegex(ValueError, "builtins is the list of the components of the library the bundle holds"):
            with_components(_load_manifest(), {**self.BUNDLE, "builtins": ["gauge-chart"]})


if __name__ == "__main__":
    unittest.main()
