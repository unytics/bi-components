"""Tests of the Streamlit example (app.py), with the testing API of Streamlit (AppTest): no browser, no model key.

    python -m pytest docs/examples/streamlit

The toy model calls the tools of the MCP server of the example server, in the loop of the playground: each visual
is a frozen `visual`, a saved dashboard an artifact opened in a live `dashboard`.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("DEMO_TODAY", "2026-12-01")   # the dates of the file: the figures below hold

import streamlit as st  # noqa: E402
from streamlit.testing.v1 import AppTest  # noqa: E402

sys.path.insert(0, str(HERE))
from events_to_cases import cases, read_events  # noqa: E402

APP = str(HERE / "app.py")
QUESTION = "Turnover by country compared with last year"


def components(app: AppTest) -> list:
    """The frames of the page (the components of the package), in the order of the page."""
    found = []

    def walk(node):
        if getattr(node, "type", None) == "bidi_component":
            found.append(node)
        for child in getattr(node, "children", {}).values():
            walk(child)
    walk(app._tree)
    return found


def markdown(app: AppTest) -> str:
    return "\n".join(element.value for element in app.markdown)


class StreamlitExampleTest(unittest.TestCase):

    def setUp(self):
        st.cache_resource.clear()   # the engine and the model of each test, BIC_MODEL included
        self.events = Path(tempfile.mkdtemp()) / "events.jsonl"
        os.environ["BIC_EVENTS_FILE"] = str(self.events)
        os.environ.pop("BIC_MODEL", None)

    def tearDown(self):
        os.environ.pop("BIC_EVENTS_FILE", None)
        os.environ.pop("BIC_MODEL", None)
        st.cache_resource.clear()

    def start(self, profile: str | None = None) -> AppTest:
        app = AppTest.from_file(APP, default_timeout=60).run()
        self.assertFalse(app.exception, app.exception)
        if profile:
            app.selectbox[0].set_value(profile).run()
        return app

    def ask(self, app: AppTest, question: str) -> AppTest:
        app.chat_input[0].set_value(question).run()
        self.assertFalse(app.exception, app.exception)
        return app

    def logged(self) -> list[dict]:
        return read_events(self.events.read_text(encoding="utf-8").splitlines())

    def test_with_origin_auth_a_session_without_the_header_of_the_proxy_gets_nothing(self):
        os.environ["ORIGIN_AUTH"] = "s3cret-value"
        try:
            app = AppTest.from_file(APP, default_timeout=60).run()
        finally:
            os.environ.pop("ORIGIN_AUTH")
        self.assertFalse(app.exception, app.exception)
        self.assertIn("unytics.io", app.error[0].value)
        self.assertFalse(app.title, "the app does not run")
        self.assertFalse(app.chat_input)

    def test_a_question_gets_tool_calls_a_frozen_visual_and_figures(self):
        app = self.ask(self.start(), QUESTION)
        self.assertEqual([message.name for message in app.chat_message], ["user", "assistant"])
        # The calls of the model, folded: the reference, the refusal of "turnover", the query, the visual
        self.assertEqual([expander.label for expander in app.expander], ["4 tool calls (1 refused)"])
        text = markdown(app)
        for name in ("**bi_components_reference**", "**query_data** · refused", "**show_dashboard**"):
            self.assertIn(name, text)
        self.assertIn("revenue €1,121,103", text)   # the figures of the extract of query_data
        # The visual: a frame of its own, its figures frozen in its HTML; the fixed dashboard is the other frame
        frames = [json.loads(frame.proto.json) for frame in components(app)]
        self.assertEqual(len(frames), 2)
        visual = next(data for data in frames if data.get("frozen"))
        self.assertEqual(visual["title"], "Revenue by country")
        self.assertIn('table="q_', visual["html"])
        self.assertIn('data-bi-state="q_', visual["html"])
        self.assertNotIn("settled_queries", visual)   # it asks nothing: Python answers no query for it
        # Both import the build of the main branch, published with the documentation, as the playground does
        self.assertEqual({data["library"] for data in frames}, {os.environ.get("BI_COMPONENTS_URL", "https://unytics.io/bi-components/dist/bi-components.js").replace("bi-components.js", "bi-components-host.js")})

    def test_a_saved_dashboard_opens_live_in_the_panel(self):
        app = self.ask(self.ask(self.start(), QUESTION), "Make it a dashboard I can explore")
        self.assertIn("**Revenue by country**  \nDashboard · Version 1", markdown(app))
        self.assertIn("#### Revenue by country  \nVersion 1 of 1", markdown(app))   # the panel, open
        self.assertEqual([button.label for button in app.button], ["Shown", "Close"])
        self.assertEqual(len(components(app)), 3)   # the visual, the saved dashboard, the fixed dashboard
        app.button(key="close-panel").click().run()
        self.assertNotIn("#### Revenue by country", markdown(app))
        self.assertEqual([button.label for button in app.button], ["Open"])
        app.button[0].click().run()
        self.assertIn("#### Revenue by country", markdown(app))

    def test_the_tools_read_with_the_rights_of_the_viewer(self):
        app = self.ask(self.start("western_europe"), "Revenue by country")
        outputs = "\n".join(code.value for code in app.code)
        self.assertIn("France", outputs)
        self.assertNotIn("Italy", outputs)
        refused = self.ask(self.start("unprovisioned"), "Revenue by country")
        self.assertIn("Access denied", markdown(refused))

    def test_a_conversation_per_viewer(self):
        app = self.ask(self.start(), QUESTION)
        app.selectbox[0].set_value("western_europe").run()
        self.assertEqual(len(app.chat_message), 0)
        app.selectbox[0].set_value("global_hq").run()
        self.assertEqual(len(app.chat_message), 2)

    def test_the_events_make_evaluation_cases(self):
        self.ask(self.start(), QUESTION)
        events = self.logged()
        answer = next(event for event in events if event["type"] == "answer")
        self.assertEqual((answer["question"], answer["ok"]), (QUESTION, True))
        self.assertIn("metrics", answer["dictionary"])
        asked = [event for event in events if event.get("tool") == "query_data"]
        self.assertEqual([event["type"] for event in asked], ["tool_refused", "query"])
        self.assertEqual((asked[1]["measures"], asked[1]["dimensions"]), (["revenue"], ["country"]))
        made = {case["question"]: case for case in cases(events)}
        self.assertEqual(made[QUESTION]["expect"]["queries"], [{"measures": ["revenue"], "dimensions": ["country"], "time": None}])

    def test_bic_model_names_a_model_with_the_signature_of_the_playground(self):
        folder = tempfile.mkdtemp()
        Path(folder, "my_test_model.py").write_text(
            "def ask(*, system, messages, tools):\n"
            "    assert 'query_data' in [tool['name'] for tool in tools] and system\n"
            "    if messages[-1]['role'] == 'user':\n"
            "        return {'text': '', 'tool_calls': [{'id': 'c1', 'name': 'query_data', 'arguments': {'measures': ['orders']}}]}\n"
            "    return 'Orders: ' + messages[-1]['content'][:30]\n", encoding="utf-8")
        sys.path.insert(0, folder)
        os.environ["BIC_MODEL"] = "my_test_model:ask"
        app = self.ask(self.start(), "How many orders?")
        self.assertIn("my_test_model:ask", "\n".join(caption.value for caption in app.caption))
        self.assertIn("Orders: {", markdown(app))
        self.assertEqual([expander.label for expander in app.expander], ["1 tool call"])

    def test_the_fixed_dashboard_is_logged_with_its_question(self):
        self.start()
        dashboard = next(event for event in self.logged() if event["type"] == "dashboard")
        self.assertIn("<score-card", dashboard["html"])
        self.assertEqual(dashboard["dashboard"], "dashboard-global_hq")


if __name__ == "__main__":
    unittest.main()
