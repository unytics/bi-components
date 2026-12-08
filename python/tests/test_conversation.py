"""The conversation loop (`bi_components.conversation`) and `validate_dashboard`, with a fake model: no key, no network.

    python3 -m unittest discover python/tests

The cases of tests/fixtures/conversation.json also run in JavaScript (tests/conversation.test.mjs). The ones that
need the validator or the default prompt read the built manifest and components-reference.txt (`npm run build`):
they are skipped when they are missing. No Node.js: the validator is in Python. Only the comparison of
`components_reference` with the JavaScript runs Node.js, when it is there.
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
from bi_components import Conversation, correction_message, dictionary_text, extract_html, load_measures, system_prompt, validate_dashboard  # noqa: E402
from bi_components.conversation import components_reference  # noqa: E402
from bi_components import conversation as module  # noqa: E402
from bi_components import validate as validate_module  # noqa: E402

FIXTURES = json.loads((REPOSITORY / "tests" / "fixtures" / "conversation.json").read_text(encoding="utf-8"))
MEASURES = json.loads((REPOSITORY / "tests" / "fixtures" / "measures.json").read_text(encoding="utf-8"))[0]["model"]


def built() -> bool:
    try:
        validate_module.built_file("bi-components.manifest.json")
        validate_module.built_file("components-reference.txt")
    except RuntimeError:
        return False
    return True


needs_built = unittest.skipUnless(built(), "needs the built files (npm run build)")


def block(html: str) -> str:
    return f"```html\n{html}\n```"


class FakeModel:
    """Answers from a list, and remembers what it was sent."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.calls = []

    def __call__(self, *, system, messages):
        self.calls.append({"system": system, "messages": [dict(message) for message in messages]})
        if not self.replies:
            raise RuntimeError("The fake model has no answer left")
        return self.replies.pop(0)


def problem_codes(answer):
    return [problem["code"] for problem in answer["problems"]]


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

    @needs_built
    def test_ask(self):
        for case in FIXTURES["ask"]:
            with self.subTest(case["name"]):
                options = dict(case["options"])
                if "maxCorrections" in options:
                    options["max_corrections"] = options.pop("maxCorrections")
                model = FakeModel(case["replies"])
                answer = Conversation(model, system="SYSTEM", id="c", **options).ask(case["question"], case["history"])
                expected = case["expected"]
                skip = len(case["history"])
                self.assertEqual(
                    {key: answer[key] for key in ("id", "ok", "html", "reply", "corrections")},
                    {key: expected[key] for key in ("id", "ok", "html", "reply", "corrections")},
                )
                self.assertEqual(problem_codes(answer), expected["problems"])
                self.assertEqual([call["messages"][skip:] for call in model.calls], expected["calls"])
                self.assertTrue(all(call["system"] == "SYSTEM" and call["messages"][:skip] == case["history"] for call in model.calls))
                self.assertEqual(answer["history"], case["history"] + expected["history"])
                self.assertEqual(len(answer["attempts"]), expected["corrections"] + 1)


class ConversationTest(unittest.TestCase):

    def test_the_text_of_the_javascript_module(self):
        source = (REPOSITORY / "src" / "conversation.js").read_text(encoding="utf-8")
        javascript = source.split("export const DEFAULT_INSTRUCTIONS = `", 1)[1].split("`;", 1)[0].replace("\\`", "`")
        self.assertEqual(module.DEFAULT_INSTRUCTIONS, javascript)
        self.assertIn("export const MODEL_WARNINGS = ['unknown-tag', 'unknown-attribute'];", source)
        self.assertEqual(module.MODEL_WARNINGS, ("unknown-tag", "unknown-attribute"))

    @needs_built
    def test_the_default_system_prompt(self):
        model = load_measures(MEASURES)
        prompt = Conversation(lambda **_: "", measures=model).system
        # The dashboard runs in a sandboxed frame (setup): the reference of a sandbox
        reference = components_reference(setup="sandbox").strip()
        self.assertEqual(prompt, f"{module.DEFAULT_INSTRUCTIONS}\n\n{reference}\n\n## Data dictionary\n\n{model.prompt_text()}")
        self.assertEqual(Conversation(lambda **_: "", measures=MEASURES).system, prompt)  # the JSON of the file
        self.assertTrue(Conversation(lambda **_: "", instructions="Use daisyUI.").system.startswith("Use daisyUI.\n\n# BI Components"))
        self.assertEqual(Conversation(lambda **_: "", system="Mine").system, "Mine")

    @needs_built
    def test_the_reference_of_an_engine(self):
        # Without capabilities: the built file. With: what the engine refuses is left out, as in JavaScript.
        built_text = validate_module.built_file("components-reference.txt").read_text(encoding="utf-8")
        version = built_text.split("\n", 1)[0].removeprefix("# BI Components ").removesuffix(": tags and attributes")
        self.assertEqual(components_reference(version=version), built_text)
        named = {"contract": "1", "modes": ["semantic"], "dictionary": {"measures": [{"name": "sales"}], "dimensions": []}}
        reference = components_reference(capabilities=named)
        self.assertLess(len(reference), len(built_text) - 2000)
        for absent in ('table="', "<source-table", "<tables-list", "\n- where:", "\n- date-column:"):
            self.assertNotIn(absent, reference)
        self.assertIn(components_reference(capabilities=named, setup="sandbox").strip(), Conversation(lambda **_: "", capabilities=named).system)
        self.assertNotIn("<url-state", components_reference(setup="sandbox"))
        self.assertIn("<url-state", Conversation(lambda **_: "", capabilities=named, setup="page").system)

    @needs_built
    @unittest.skipUnless(shutil.which("node") and (REPOSITORY / "src" / "manifest.js").is_file(), "needs Node.js and the repository")
    def test_the_reference_of_an_engine_is_the_one_of_javascript(self):
        manifest = validate_module.load_manifest()
        engines = (None, {"contract": "1", "modes": ["semantic"]}, {"contract": "1", "modes": ["table"]}, {"contract": "1", "modes": ["semantic", "table"]}, {"contract": "1", "modes": ["named"]},
                   {"contract": "1", "modes": ["semantic", "table"], "views": {"dialect": "duckdb", "tables": {"orders": ["date"], "countries": ["country"]}}})
        for capabilities, setup in [(engine, setup) for engine in engines for setup in (None, "sandbox")]:
            with self.subTest(capabilities=capabilities, setup=setup):
                # The manifest on the standard input: the JavaScript reads the same JSON as the Python
                script = f"import {{ readFileSync }} from 'node:fs'; import {{ componentsReference }} from './src/manifest.js'; process.stdout.write(componentsReference(JSON.parse(readFileSync(0, 'utf8')), {{ capabilities: {json.dumps(capabilities)}, setup: {json.dumps(setup)} }}))"
                result = subprocess.run([shutil.which("node"), "--input-type=module", "-e", script], input=json.dumps(manifest), capture_output=True, text=True, cwd=REPOSITORY, timeout=60, check=True)
                self.assertEqual(components_reference(manifest, capabilities=capabilities, setup=setup), result.stdout)

    @needs_built
    def test_the_history_and_the_synonyms_of_a_file_of_measures(self):
        model = FakeModel([
            block('<score-card measure="turnover"></score-card>'),
            block('<score-card measure="revenue"></score-card>'),
            f"By country.\n{block('<bar-chart measure=\"revenue\" by=\"country\"></bar-chart>')}",
        ])
        conversation = Conversation(model, measures=MEASURES, id="sales")
        first = conversation.ask("Revenue")
        self.assertEqual((first["id"], first["ok"], first["corrections"]), ("sales-1", True, 1))
        self.assertIn('Did you mean "revenue"?', model.calls[1]["messages"][2]["content"])
        second = conversation.ask("By country")
        self.assertEqual((second["id"], second["reply"]), ("sales-2", "By country."))
        self.assertEqual([message["content"] for message in model.calls[2]["messages"]], ["Revenue", block('<score-card measure="revenue"></score-card>'), "By country"])
        self.assertEqual(len(conversation.history), 4)
        again = Conversation(FakeModel([block('<score-card measure="orders"></score-card>')]), measures=MEASURES, id="sales", history=conversation.history)
        self.assertEqual(again.ask("Orders")["id"], "sales-3")

    def test_events(self):
        events = []
        validate = lambda html: {"errors": [] if "revenue" in html else [{"code": "unknown-measure", "line": 1, "message": "No profit"}], "warnings": []}
        model = FakeModel([block('<score-card measure="profit"></score-card>'), block('<score-card measure="revenue"></score-card>')])
        Conversation(model, system="S", validate=validate, id="c", on_event=events.append).ask("Profit")
        self.assertEqual([event["type"] for event in events], ["question", "validation", "correction", "validation", "answer"])
        self.assertTrue(all(event["dashboard"] == "c-1" and event["time"].endswith("Z") for event in events))
        self.assertEqual((events[0]["question"], events[0]["turn"]), ("Profit", 1))
        self.assertEqual((events[1]["ok"], events[1]["errors"]), (False, ["No profit"]))
        self.assertEqual((events[2]["reason"], events[2]["attempt"]), ("validation", 1))
        answer = events[4]
        self.assertEqual({key: answer[key] for key in ("question", "ok", "corrections", "html")}, {"question": "Profit", "ok": True, "corrections": 1, "html": '<score-card measure="revenue"></score-card>'})
        self.assertTrue(isinstance(answer["duration_ms"], int) and isinstance(answer["model_ms"], int))

    def test_an_on_event_that_fails_does_not_stop_the_conversation(self):
        def broken(event):
            raise RuntimeError("log full")

        with self.assertLogs("bi_components", "ERROR"):
            answer = Conversation(lambda **_: block("<p></p>"), system="S", validate=lambda html: {"errors": [], "warnings": []}, on_event=broken).ask("?")
        self.assertTrue(answer["ok"])

    def test_warnings_an_unknown_tag_or_attribute_is_a_problem_for_a_model(self):
        validate = lambda html: {"errors": [], "warnings": [{"code": "unknown-attribute", "line": 1, "message": "A"}, {"code": "other", "line": 2, "message": "B"}]}
        strict = Conversation(lambda **_: block("<p></p>"), system="S", validate=validate, max_corrections=0).ask("?")
        self.assertEqual(problem_codes(strict), ["unknown-attribute"])
        self.assertEqual([warning["code"] for warning in strict["warnings"]], ["other"])
        loose = Conversation(lambda **_: block("<p></p>"), system="S", validate=validate, strict_warnings=()).ask("?")
        self.assertTrue(loose["ok"])
        self.assertEqual(len(loose["warnings"]), 2)

    def test_a_model_that_fails(self):
        events = []

        def failing(**_):
            raise ConnectionError("rate limited")

        conversation = Conversation(failing, system="S", on_event=events.append)
        with self.assertRaisesRegex(ConnectionError, "rate limited"):
            conversation.ask("Revenue")
        self.assertEqual([event["type"] for event in events], ["question", "model_error"])
        self.assertEqual(events[1]["message"], "rate limited")
        self.assertEqual(conversation.history, [])
        with self.assertRaisesRegex(TypeError, "model must return the text"):
            Conversation(lambda **_: {"text": "x"}, system="S").ask("?")

    def test_wrong_options(self):
        with self.assertRaisesRegex(TypeError, "needs model"):
            Conversation(None)
        with self.assertRaisesRegex(TypeError, "max_corrections"):
            Conversation(lambda **_: "", system="S", max_corrections=-1)

    def test_exported_by_the_package(self):
        for name in ("Conversation", "system_prompt", "dictionary_text", "extract_html", "correction_message", "validate_dashboard"):
            self.assertIn(name, bi_components.__all__)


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
    def test_a_conversation_checks_the_queries_with_the_engine_of_its_measures(self):
        # A sort the browser accepts and the engine refuses: the model is told what the engine says
        model = FakeModel([
            block('<bar-chart measure="revenue" by="country" sort-by="orders"></bar-chart>'),
            block('<bar-chart measure="revenue" by="country" sort-by="revenue"></bar-chart>'),
        ])
        answer = Conversation(model, measures=MEASURES).ask("Revenue by country")
        self.assertEqual((answer["ok"], answer["corrections"]), (True, 1))
        self.assertIn("The engine refuses the query of <bar-chart>: Invalid sort_by: orders.", model.calls[1]["messages"][-1]["content"])

    def test_without_the_built_files_the_error_says_what_to_do(self):
        with mock.patch.object(validate_module, "PLACES", (Path("/nowhere"),)):
            with self.assertRaisesRegex(RuntimeError, "npm run build"):
                validate_module.built_file("bi-components.manifest.json")


if __name__ == "__main__":
    unittest.main()
