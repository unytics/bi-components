"""bi_components.chat: the chat kit, served. The page, api/ask with a recorded model (no key, no network), the queries
of a saved dashboard, a saved artifact, the measures guessed from a file, and the command. The app is called as ASGI,
with no HTTP client.

    python3 -m unittest discover python/tests      # skipped without starlette, fastmcp and duckdb: pip install "bi-components[chat]"
"""

from __future__ import annotations

import asyncio
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

try:
    import duckdb

    from bi_components import FileSystemArtifactStore
    from bi_components.agent import recorded_model
    from bi_components.chat import create_chat_app, guess_measures, load_engine, main
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None

DATA = ROOT / "docs" / "examples" / "data"
MEASURES = ROOT / "docs" / "examples" / "server" / "engines" / "measures.yaml"
FROZEN = '<bar-chart table="$q1" by="country" measure="revenue"></bar-chart>'
LIVE = '<bar-chart measure="revenue" by="country"></bar-chart>'


def call(app, method: str, path: str, body=None) -> tuple[int, dict, bytes]:
    """One request to the ASGI app: its status, headers and body."""
    payload = json.dumps(body).encode() if body is not None else b""
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "", "server": ("test", 80),
             "client": ("test", 1), "headers": [(b"content-type", b"application/json"), (b"host", b"test")]}
    sent, answer = [False], {"status": 0, "headers": {}, "body": b""}

    async def receive():
        if sent[0]:
            return {"type": "http.disconnect"}
        sent[0] = True
        return {"type": "http.request", "body": payload, "more_body": False}

    async def send(message):
        if message["type"] == "http.response.start":
            answer["status"] = message["status"]
            answer["headers"] = {key.decode().lower(): value.decode() for key, value in message.get("headers", [])}
        elif message["type"] == "http.response.body":
            answer["body"] += message.get("body", b"")

    asyncio.run(app(scope, receive, send))
    return answer["status"], answer["headers"], answer["body"]


@unittest.skipIf(duckdb is None, "starlette, fastmcp and duckdb are not installed")
class ChatAppTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = FileSystemArtifactStore(folder.name)
        self.engine = load_engine(measures=str(MEASURES), data=[str(DATA / "orders.csv")])

    def app(self, model):
        return create_chat_app(self.engine, model, artifacts=self.store, name="Recorded")

    def test_the_page_mounts_the_kit_with_the_library_of_the_package(self):
        status, _, body = call(self.app(None), "GET", "/")
        page = body.decode()
        self.assertEqual(status, 200)
        self.assertIn('href="static/chat.css"', page)
        self.assertIn('from "./static/bi-components-chat.js"', page)
        self.assertIn('"connected": false', page)
        self.assertIn('"newChatButton": true', page)  # no list of conversations: the + of the composer starts one
        status, headers, _ = call(self.app(None), "GET", "/static/bi-components-chat.js")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("access-control-allow-origin"), "*")

    def test_ask_runs_the_loop_and_answers_parts(self):
        model = recorded_model([
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"calls": [{"name": "show_dashboard", "arguments": {"title": "By country", "html": FROZEN}}]},
            {"calls": [{"name": "save_artifact", "arguments": {"title": "Countries", "html": LIVE}}]},
            {"text": "France leads."},
        ])
        status, _, body = call(self.app(model), "POST", "/api/ask", {"question": "Revenue by country?", "history": []})
        self.assertEqual(status, 200, body)
        answer = json.loads(body)
        self.assertEqual([part["type"] for part in answer["parts"]], ["tool", "tool", "visual", "tool", "artifact", "text"])
        artifact = answer["parts"][4]
        self.assertEqual(artifact["url"], f"api/artifacts/{artifact['id']}")
        self.assertEqual(answer["title"], "By country")
        self.assertEqual(answer["history"][0], {"role": "user", "content": "Revenue by country?"})
        # The saved dashboard, and its queries, answered by the engine
        status, _, body = call(self.app(model), "GET", f"/api/artifacts/{artifact['id']}")
        self.assertEqual((status, json.loads(body)["html"]), (200, LIVE))
        query = {"q1": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"]}}
        status, _, body = call(self.app(model), "POST", "/api/queries", {"queries": query})
        self.assertEqual(status, 200, body)
        self.assertTrue(json.loads(body)["answers"]["q1"]["rows"])

    def test_refusals(self):
        self.assertEqual(call(self.app(None), "POST", "/api/ask", {"question": "Hello"})[0], 404)
        model = recorded_model([{"text": "Hi"}])
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": ""})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": "x" * 2001})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": "Hi", "history": [{"role": "nobody"}]})[0], 422)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/missing")[0], 404)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/..%2Fsecret")[0], 404)
        self.assertEqual(call(self.app(model), "POST", "/api/queries", {"queries": "no"})[0], 422)


@unittest.skipIf(duckdb is None, "starlette, fastmcp and duckdb are not installed")
class CommandTest(unittest.TestCase):
    def test_measures_are_guessed_from_the_columns(self):
        connection = duckdb.connect(":memory:")
        connection.execute("create table orders as select * from read_csv_auto(?)", [str(DATA / "orders.csv")])
        guessed = guess_measures(connection, "orders")
        self.assertEqual(guessed["time_column"], "date")
        self.assertEqual({item["name"] for item in guessed["dimensions"]}, {"country", "category", "channel", "customer_type"})
        self.assertEqual({item["name"] for item in guessed["measures"]}, {"rows", "quantity", "revenue"})
        engine = load_engine(data=[str(DATA / "orders.csv")])
        answer = engine.query({"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"]})
        self.assertTrue(answer["rows"])

    def test_the_command_says_what_is_wrong(self):
        for argv in (["--model", "no_colon"], ["--model", "json:nothing_here", "--data", str(DATA / "orders.csv")], []):
            stderr = io.StringIO()
            with redirect_stderr(stderr):
                self.assertEqual(main(argv), 1)
            self.assertTrue(stderr.getvalue().strip())


if __name__ == "__main__":
    unittest.main()
