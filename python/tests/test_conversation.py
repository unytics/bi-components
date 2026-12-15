"""The helpers of a conversation (`bi_components.conversation`) and `validate_dashboard`: no model, no network.

    python3 -m unittest discover python/tests

The cases of tests/fixtures/conversation.json also run in JavaScript (tests/conversation.test.mjs), which alone runs
its "ask" cases: the loop of JavaScript (`createConversation`). In Python, the loop is the one of an MCP server, whose
model calls tools (docs/examples/server/agent.py, tested there). The tests that need the validator or the reference
read the built manifest and components-reference.txt (`npm run build`): they are skipped when they are missing. No
Node.js: the validator is in Python. Only the comparison of `components_reference` with the JavaScript runs Node.js,
when it is there.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
REPOSITORY = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

import bi_components  # noqa: E402
from bi_components import load_measures  # noqa: E402
from bi_components.conversation import correction_message, dictionary_text, extract_html, html_system_prompt as system_prompt  # noqa: E402
from bi_components.validate import validate_dashboard  # noqa: E402
from bi_components.conversation import components_reference  # noqa: E402
from bi_components import conversation as module  # noqa: E402
from bi_components import validate as validate_module  # noqa: E402

FIXTURES = json.loads((REPOSITORY / "tests" / "fixtures" / "conversation.json").read_text(encoding="utf-8"))
MEASURES = json.loads((REPOSITORY / "tests" / "fixtures" / "measures.json").read_text(encoding="utf-8"))[0]["model"]


def built() -> bool:
    try:
        validate_module._built_file("bi-components.manifest.json")
        validate_module._built_file("components-reference.txt")
    except RuntimeError:
        return False
    return True


needs_built = unittest.skipUnless(built(), "needs the built files (npm run build)")


class SharedCasesTest(unittest.TestCase):
    """The cases JavaScript runs too."""

    def test_extract_html(self):
        for case in FIXTURES["extract"]:
            with self.subTest(case["name"]):
                self.assertEqual(extract_html(case["text"]), (case["html"], case["reply"]))

    def test_correction_message(self):
        for case in FIXTURES["correction"]:
            with self.subTest(case["name"]):
                self.assertEqual(correction_message(case["problems"]), case["message"])

    def test_dictionary_text(self):
        for case in FIXTURES["dictionary_text"]:
            with self.subTest(case["name"]):
                self.assertEqual(dictionary_text(**case["source"]), case["text"])

    def test_system_prompt(self):
        for case in FIXTURES["prompt"]:
            with self.subTest(case["name"]):
                self.assertEqual(system_prompt(**case["options"]), case["prompt"])


class ConversationTest(unittest.TestCase):

    def test_the_text_of_the_javascript_module(self):
        source = (REPOSITORY / "src" / "conversation.js").read_text(encoding="utf-8")
        javascript = source.split("export const DEFAULT_INSTRUCTIONS = `", 1)[1].split("`;", 1)[0].replace("\\`", "`")
        self.assertEqual(module.DEFAULT_INSTRUCTIONS, javascript)
        self.assertIn("export const MODEL_WARNINGS = ['unknown-tag', 'unknown-attribute', 'markdown-figure'];", source)
        self.assertEqual(module.MODEL_WARNINGS, ("unknown-tag", "unknown-attribute", "markdown-figure"))

    @needs_built
    def test_the_default_system_prompt(self):
        model = load_measures(MEASURES)
        # The dashboard runs in a sandboxed frame (setup): the reference of a sandbox
        reference = components_reference(setup="sandbox").strip()
        prompt = system_prompt(reference=reference, dictionary=dictionary_text(measures=model))
        self.assertEqual(prompt, f"{module.DEFAULT_INSTRUCTIONS}\n\n{reference}\n\n## Data dictionary\n\n{model.prompt_text()}")
        self.assertTrue(system_prompt(instructions="Use daisyUI.", reference=reference).startswith("Use daisyUI.\n\n# BI Components"))

    @needs_built
    def test_the_reference_of_an_engine(self):
        # Without capabilities: the built file. With: what the engine refuses is left out, as in JavaScript.
        built_text = validate_module._built_file("components-reference.txt").read_text(encoding="utf-8")
        version = built_text.split("\n", 1)[0].removeprefix("# BI Components ").removesuffix(": tags and attributes")
        self.assertEqual(components_reference(version=version), built_text)
        named = {"contract": "1", "modes": ["semantic"], "dictionary": {"measures": [{"name": "sales"}], "dimensions": []}}
        reference = components_reference(capabilities=named)
        self.assertLess(len(reference), len(built_text) - 2000)
        for absent in ('table="', "<source-table", "<tables-list", "\n- where:", "\n- date-column:"):
            self.assertNotIn(absent, reference)
        self.assertNotIn("<url-state", components_reference(setup="sandbox"))
        self.assertIn("<url-state", components_reference(capabilities=named, setup="page"))

    @needs_built
    @unittest.skipUnless(shutil.which("node") and (REPOSITORY / "src" / "manifest.js").is_file(), "needs Node.js and the repository")
    def test_the_reference_of_an_engine_is_the_one_of_javascript(self):
        manifest = validate_module._load_manifest()
        engines = (None, {"contract": "1", "modes": ["semantic"]}, {"contract": "1", "modes": ["table"]}, {"contract": "1", "modes": ["semantic", "table"]}, {"contract": "1", "modes": ["named"]},
                   {"contract": "1", "modes": ["semantic", "table"], "views": {"dialect": "duckdb", "tables": {"orders": ["date"], "countries": ["country"]}}})
        for capabilities, setup in [(engine, setup) for engine in engines for setup in (None, "sandbox")]:
            with self.subTest(capabilities=capabilities, setup=setup):
                # The manifest on the standard input: the JavaScript reads the same JSON as the Python
                script = f"import {{ readFileSync }} from 'node:fs'; import {{ componentsReference }} from './src/manifest.js'; process.stdout.write(componentsReference(JSON.parse(readFileSync(0, 'utf8')), {{ capabilities: {json.dumps(capabilities)}, setup: {json.dumps(setup)} }}))"
                result = subprocess.run([shutil.which("node"), "--input-type=module", "-e", script], input=json.dumps(manifest), capture_output=True, text=True, cwd=REPOSITORY, timeout=60, check=True)
                self.assertEqual(components_reference(manifest, capabilities=capabilities, setup=setup), result.stdout)

    def test_exported_by_the_package(self):
        for name in ("html_system_prompt", "dictionary_text", "extract_html", "correction_message"):
            self.assertIn(name, module.__all__)
        self.assertIn("validate_dashboard", validate_module.__all__)
        # The loop of a conversation is the one of an MCP server (docs/examples/server/agent.py): `Conversation` is
        # what is kept of one (bi_components.store), it asks no model
        self.assertIn("Conversation", bi_components.__all__)
        self.assertFalse(any(hasattr(bi_components.Conversation, name) for name in ("ask", "turn", "run")))


class ValidateDashboardTest(unittest.TestCase):

    @needs_built
    def test_the_validator_of_the_library(self):
        result = validate_dashboard('<bar-chart measure="turnover" by="country" />', setup="sandbox", dictionary={"metrics": ["revenue"], "dimensions": ["country"], "synonyms": {"turnover": "revenue"}})
        self.assertFalse(result["ok"])
        codes = [error["code"] for error in result["errors"]]
        self.assertEqual(codes, ["self-closed-tag", "unknown-measure"])
        self.assertTrue(any('Did you mean "revenue"?' in error["message"] for error in result["errors"]))
        self.assertTrue(validate_dashboard('<score-card measure="revenue"></score-card>')["ok"])

    @needs_built
    def test_wrong_options_raise_the_error_of_the_validator(self):
        with self.assertRaisesRegex(TypeError, "dictionary is"):
            validate_dashboard("<p></p>", dictionary={"metrics": "revenue"})
        with self.assertRaisesRegex(ValueError, 'Unknown setup "frame"'):
            validate_dashboard("<p></p>", setup="frame")

    @needs_built
    def test_no_process_is_started(self):
        """No Node.js, no JavaScript engine: the validator runs in this process."""
        import subprocess

        with mock.patch.object(subprocess, "run", side_effect=AssertionError("a process")), mock.patch.object(subprocess, "Popen", side_effect=AssertionError("a process")):
            self.assertTrue(validate_dashboard('<score-card measure="revenue"></score-card>', setup="sandbox")["ok"])

    @needs_built
    def test_the_queries_are_checked_with_the_engine_of_the_measures(self):
        # A sort the browser accepts and the engine refuses: the problem says what the engine says
        refused = validate_dashboard('<bar-chart measure="revenue" by="country" sort-by="orders"></bar-chart>', setup="sandbox", measures=MEASURES)
        self.assertFalse(refused["ok"])
        self.assertIn("The engine refuses the query of <bar-chart>: Invalid sort_by: orders.", correction_message(refused["errors"]))
        self.assertTrue(validate_dashboard('<bar-chart measure="revenue" by="country" sort-by="revenue"></bar-chart>', setup="sandbox", measures=MEASURES)["ok"])

    def test_without_the_built_files_the_error_says_what_to_do(self):
        with mock.patch.object(validate_module, "PLACES", (Path("/nowhere"),)):
            with self.assertRaisesRegex(RuntimeError, "npm run build"):
                validate_module._built_file("bi-components.manifest.json")


if __name__ == "__main__":
    unittest.main()
