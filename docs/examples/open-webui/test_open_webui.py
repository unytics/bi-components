"""The tool server of the Open WebUI example, without Open WebUI and without a model.

The tool calls come from a recorded conversation (recorded_conversation.json): the reference, a dashboard with a
measure that does not exist (refused, its problems go back to the model), then the corrected one (shown). The
queries the page in the conversation would send are then answered, within the rights of the user.

    python -m unittest docs/examples/open-webui/test_open_webui.py

Needs fastapi, httpx, duckdb and the Python package of BI Components (from python/, with dist/ built).
"""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from fastapi.testclient import TestClient  # noqa: E402

from bi_components.answer import format_of  # noqa: E402

import fake_model  # noqa: E402
import server  # noqa: E402

RECORDING = json.loads((HERE / "recorded_conversation.json").read_text(encoding="utf-8"))
CONFIG = re.compile(r'<script type="application/json" id="config">(.*?)</script>', re.S)


def call(client: TestClient, turn: dict, headers: dict | None = None):
    """A tool call as Open WebUI sends it to a tool server of OpenAPI: the arguments as the JSON body."""
    if turn["tool"] == "bi_components_reference":
        return client.get("/reference", headers=headers or {})
    return client.post(f"/{turn['tool']}", json=turn["arguments"], headers=headers or {})


def config_of(page: str) -> dict:
    return json.loads(CONFIG.search(page).group(1))


def semantic(measures, dimensions=(), filters=None):
    return {"contract": 2, "mode": "semantic", "measures": list(measures), "dimensions": list(dimensions), **({"filters": filters} if filters else {})}


class RecordedConversation(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(server.app)
        self.turns = RECORDING["turns"]

    def test_the_reference_has_the_tags_the_measures_and_the_scope_of_the_user(self):
        response = call(self.client, self.turns[0])
        self.assertEqual(response.status_code, 200)
        text = response.text
        self.assertIn("<bar-chart", text)
        self.assertIn("revenue", text)
        self.assertIn("country: France, Germany, Italy, Spain", text)
        self.assertNotIn("nullif", text)  # names only, never the SQL of a measure (avg_order_value)
        self.assertNotIn("source-table", text)  # what a sandboxed frame refuses is left out

    def test_a_refused_dashboard_goes_back_to_the_model_with_its_problems(self):
        response = call(self.client, self.turns[1])
        self.assertEqual(response.status_code, 200)
        # JSON without Content-Disposition: inline, so Open WebUI gives it to the model as the result of the tool
        self.assertTrue(response.headers["content-type"].startswith("application/json"))
        self.assertNotIn("content-disposition", response.headers)
        body = response.json()
        self.assertIs(body["shown"], False)
        self.assertEqual([(problem["line"], problem["code"]) for problem in body["problems"]], [(9, "unknown-measure")])
        self.assertIn('"profit" is not a measure the server knows', body["problems"][0]["message"])
        self.assertIn("revenue", body["problems"][0]["message"])

    def test_the_corrected_dashboard_is_shown_inline(self):
        response = call(self.client, self.turns[2])
        self.assertEqual(response.status_code, 200)
        # What Open WebUI 0.14.0 looks for to show a result in a frame (backend/open_webui/utils/middleware.py)
        self.assertIn("inline", response.headers["content-disposition"])
        self.assertIn("text/html", response.headers["content-type"])
        page = response.text
        config = config_of(page)
        self.assertEqual(config["html"], self.turns[2]["arguments"]["html"])
        self.assertEqual(config["queries"], f"{server.PUBLIC_URL}/queries")
        self.assertTrue(config["host"].endswith("/static/bi-components-host.js"))
        self.assertEqual(server.verify(config["token"]), server.rights_for(None))
        # The HTML of the model is data in the page, never markup of it
        self.assertNotIn("<bar-chart", page)

    def test_the_text_of_a_dashboard_cannot_close_the_script_it_sits_in(self):
        html = '<p>x</p></script><script>parent.postMessage({type: "input:prompt:submit", text: "hi"}, "*")</script>'
        page = server.dashboard_page(html, server.sign({}))
        self.assertEqual(page.count("<script"), 2)  # the settings and the module of dashboard.html
        self.assertEqual(config_of(page)["html"], html)

    def test_the_tools_open_webui_sees(self):
        spec = self.client.get("/openapi.json").json()
        operations = sorted(operation["operationId"] for path in spec["paths"].values() for operation in path.values())
        self.assertEqual(operations, ["bi_components_reference", "show_dashboard"])  # /queries is not a tool


class Queries(unittest.TestCase):
    """The queries of the page in the conversation: POST /queries, with the token of the dashboard."""

    def setUp(self):
        self.client = TestClient(server.app)
        page = call(self.client, RECORDING["turns"][2]).text
        self.token = config_of(page)["token"]

    def ask(self, queries, token=None):
        return self.client.post("/queries", json={"token": token or self.token, "queries": queries}, headers={"Origin": "null"})

    def test_queries_are_answered_within_the_rights_of_the_user(self):
        response = self.ask({"a": semantic(["revenue"], ["country"]), "b": semantic(["orders"])})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["access-control-allow-origin"], "*")
        answers = response.json()["answers"]
        self.assertEqual(sorted(row["country"] for row in answers["a"]["rows"]), ["France", "Germany", "Italy", "Spain"])
        self.assertEqual(format_of(answers["a"], "revenue"), "eur")
        self.assertEqual([column["name"] for column in answers["a"]["columns"]], ["country", "revenue"])
        self.assertGreater(answers["b"]["rows"][0]["orders"], 0)

    def test_each_query_is_checked_on_its_own(self):
        answers = self.ask({
            "fine": semantic(["revenue"], ["channel"]),
            "unknown": semantic(["salary"]),
            "belgium": semantic(["revenue"], [], [{"dimension": "country", "values": ["Belgium"]}]),
            "sql": {"contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"]},
        }).json()["answers"]
        self.assertIn("rows", answers["fine"])
        self.assertIn("salary", answers["unknown"]["error"])
        self.assertIn("error", answers["belgium"])
        self.assertIn("error", answers["sql"])

    def test_a_query_without_a_valid_token_is_refused(self):
        tampered = self.token.replace(self.token.split(".")[0], server._b64(json.dumps({"rights": {}, "exp": 9999999999}).encode()))
        for token in ("", "x.y", tampered, server.sign({"country": ["Belgium"]}, ttl=-1)):
            response = self.client.post("/queries", json={"token": token, "queries": {"a": semantic(["revenue"])}})
            self.assertEqual(response.status_code, 401, token)
            self.assertEqual(response.headers["access-control-allow-origin"], "*")

    def test_the_preflight_of_the_page(self):
        response = self.client.options("/queries", headers={"Origin": "null", "Access-Control-Request-Method": "POST"})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers["access-control-allow-headers"], "Content-Type")

    def test_the_files_of_the_library_are_served_to_any_origin(self):
        response = self.client.get("/static/bi-components-host.js")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["access-control-allow-origin"], "*")
        self.assertEqual(self.client.get("/static/server.py").status_code, 404)


class Key(unittest.TestCase):
    def test_with_a_key_the_tools_need_it(self):
        client = TestClient(server.app)
        saved, server.TOOL_KEY = server.TOOL_KEY, "secret-key"
        try:
            self.assertEqual(call(client, RECORDING["turns"][0]).status_code, 401)
            self.assertEqual(call(client, RECORDING["turns"][2], {"Authorization": "Bearer wrong"}).status_code, 401)
            self.assertEqual(call(client, RECORDING["turns"][2], {"Authorization": "Bearer secret-key"}).status_code, 200)
        finally:
            server.TOOL_KEY = saved


class FakeModel(unittest.TestCase):
    """fake_model.py replays the recording, one turn per tool result since the question."""

    def test_it_replays_the_turns(self):
        tools = [{"type": "function", "function": {"name": name}} for name in ("bi_components_reference", "show_dashboard")]
        messages = [{"role": "user", "content": RECORDING["question"]}]
        calls = []
        for _ in RECORDING["turns"]:
            message = fake_model.completion({"messages": messages, "tools": tools})
            if message.get("tool_calls"):
                calls.append(message["tool_calls"][0]["function"]["name"])
                messages += [message, {"role": "tool", "content": "..."}]
            else:
                text = message["content"]
        self.assertEqual(calls, ["bi_components_reference", "show_dashboard", "show_dashboard"])
        self.assertIn("France", text)
        # A new question starts again
        again = fake_model.completion({"messages": [*messages, {"role": "user", "content": "again"}], "tools": tools})
        self.assertEqual(again["tool_calls"][0]["function"]["name"], "bi_components_reference")


if __name__ == "__main__":
    unittest.main()
