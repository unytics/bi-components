"""bi_components.chat: the chat kit, served. The page, api/ask with a recorded model (no key, no network), the queries
of a saved dashboard, a saved artifact, the measures guessed from a file, and the command. The app is called as ASGI,
with no HTTP client.

    python3 -m unittest discover python/tests      # skipped without starlette, fastmcp and duckdb: pip install "bi-components[chat]"
"""

from __future__ import annotations

import asyncio
import io
import json
import re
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

    from bi_components import Artifact, Caller, FileSystemArtifactStore, MemoryArtifactStore
    from bi_components.errors import Forbidden
    from bi_components.testing import recorded_model
    from bi_components.chat import _guess_measures as guess_measures, _load_engine as load_engine, _main as main, create_chat_app
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None

DATA = ROOT / "docs" / "examples" / "data"
MEASURES = ROOT / "docs" / "examples" / "server" / "engines" / "measures.yaml"
FROZEN = '<bar-chart table="$q1" by="country" measure="revenue"></bar-chart>'
LIVE = '<bar-chart measure="revenue" by="country"></bar-chart>'


def call(app, method: str, path: str, body=None, headers=()) -> tuple[int, dict, bytes]:
    """One request to the ASGI app: its status, headers and body (all of it, when it streams). `body`: JSON, or bytes
    sent as they are."""
    payload = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else b""
    scope = {"type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"}, "http_version": "1.1", "method": method, "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "", "server": ("test", 80),
             "client": ("test", 1), "headers": [(b"content-type", b"application/json"), (b"host", b"test"), *headers]}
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

    def app(self, model, rights=lambda request: None):
        return create_chat_app(self.engine, {"Recorded": model} if model else None, caller=lambda request: Caller(rights=rights(request), artifacts=self.store))

    def test_the_rights_of_whoever_sent_the_request(self):
        # caller(request): the tools of api/ask and api/queries read with the rights of the request that called them
        def rights(request):
            return {"country": [request.headers["x-country"]]}

        query = {"q1": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}
        for country in ("France", "Spain"):
            status, _, body = call(self.app(None, rights), "POST", "/api/queries", {"queries": query}, headers=[(b"x-country", country.encode())])
            self.assertEqual(status, 200, body)
            self.assertEqual({row["country"] for row in json.loads(body)["answers"]["q1"]["rows"]}, {country})
            model = recorded_model([{"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]}, {"text": "Read."}])
            status, _, body = call(self.app(model, rights), "POST", "/api/ask", {"question": "By country?"}, headers=[(b"x-country", country.encode())])
            self.assertEqual(status, 200, body)
            read = json.dumps(json.loads(body)["history"])
            self.assertIn(country, read)
            self.assertNotIn("Spain" if country == "France" else "France", read)

    def test_the_caller_is_read_once_per_request(self):
        made = []

        def caller(request):
            made.append(request.url.path)
            return Caller(rights=None, user="ana", artifacts=self.store)

        model = recorded_model([
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"]}}]},
            {"calls": [{"name": "save_artifact", "arguments": {"title": "Countries", "html": LIVE}}]},
            {"text": "Done."},
        ])
        app = create_chat_app(self.engine, model, caller=caller)
        status, _, body = call(app, "POST", "/api/ask", {"question": "By country?"})
        self.assertEqual(status, 200, body)
        self.assertEqual(made, ["/api/ask"])   # three tools, one caller
        saved = [part for part in json.loads(body)["parts"] if part["type"] == "artifact"][0]
        self.assertEqual(self.store.get(saved["id"]).owner, "ana")
        # Something else than a Caller: refused at once
        with self.assertRaises(TypeError):
            call(create_chat_app(self.engine, None, caller=lambda request: {"country": ["France"]}), "POST", "/api/queries", {"queries": {}})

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
        query = {"q1": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}
        status, _, body = call(self.app(model), "POST", "/api/queries", {"queries": query})
        self.assertEqual(status, 200, body)
        self.assertTrue(json.loads(body)["answers"]["q1"]["rows"])

    def test_without_a_store_nothing_is_saved(self):
        # The tools of data by default, then save_artifact, always, and never run_queries (the panel asks api/queries).
        # A caller without a store: save_artifact refuses, api/artifacts 404
        from fastmcp import Client

        model = recorded_model([{"calls": [{"name": "save_artifact", "arguments": {"title": "Countries", "html": LIVE}}]}, {"text": "Done."}])
        app = create_chat_app(self.engine, model, caller=lambda request: Caller(rights=None))

        async def names():
            async with Client(app.state.mcp) as client:
                return [tool.name for tool in await client.list_tools()]

        self.assertEqual(asyncio.run(names()), ["describe_data", "bi_components_reference", "query_data", "show_dashboard", "save_artifact"])
        status, _, body = call(app, "POST", "/api/ask", {"question": "A dashboard by country?"})
        self.assertEqual(status, 200, body)
        self.assertIn("No artifact is kept here for this person", json.dumps(json.loads(body)["history"]))
        self.assertNotIn("artifact", [part["type"] for part in json.loads(body)["parts"]])
        self.assertEqual(call(app, "GET", "/api/artifacts/anything")[0], 404)
        with_store = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, artifacts=self.store))
        saved = self.store.save(Artifact(html=LIVE, title="Countries"))
        self.assertEqual(call(with_store, "GET", f"/api/artifacts/{saved.id}")[0], 200)
        with self.assertRaisesRegex(TypeError, "artifacts is an ArtifactStore"):
            Caller(rights=None, artifacts=lambda artifact: None)

    def test_api_artifacts_reads_the_store_of_whoever_asks(self):
        class Hidden(MemoryArtifactStore):
            hidden: set = set()

            def read_version(self, artifact_id, version):
                if artifact_id in self.hidden:
                    raise Forbidden("Not yours")
                return super().read_version(artifact_id, version)

        theirs, mine = MemoryArtifactStore(), Hidden()
        saved = theirs.save(Artifact(html=LIVE, title="Theirs", author="bob"))
        mine.save(Artifact(html=LIVE, title="Secret", id="secret"))
        mine.hidden = {"secret"}
        stores = {"bob": theirs, "ana": mine}
        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, user=request.headers["x-user"],
                                                                              artifacts=stores[request.headers["x-user"]]))
        status, _, body = call(app, "GET", f"/api/artifacts/{saved.id}", headers=[(b"x-user", b"bob")])
        self.assertEqual((status, json.loads(body)["owner"]), (200, "bob"))
        self.assertEqual(call(app, "GET", f"/api/artifacts/{saved.id}", headers=[(b"x-user", b"ana")])[0], 404)
        self.assertEqual(call(app, "GET", "/api/artifacts/secret", headers=[(b"x-user", b"ana")])[0], 403)

    def test_ask_streams_server_sent_events_when_the_page_asks_them(self):
        model = recorded_model([
            {"text": "Reading.", "calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"text": "France leads."},
        ])
        status, headers, body = call(self.app(model), "POST", "/api/ask", {"question": "Revenue by country?"}, headers=[(b"accept", b"text/event-stream")])
        self.assertEqual(status, 200, body)
        self.assertTrue(headers["content-type"].startswith("text/event-stream"))
        self.assertEqual((headers["cache-control"], headers["x-accel-buffering"]), ("no-cache", "no"))
        events = [json.loads(line[len("data: "):]) for line in body.decode().split("\n\n") if line]
        self.assertEqual([event["type"] for event in events], ["text", "tool_call", "part", "text", "done"])
        self.assertEqual([part["type"] for part in events[-1]["parts"]], ["text", "tool", "text"])
        # An error once the answer has started: an event, never the error itself
        def broken(**_):
            raise RuntimeError("secret detail")
        status, _, body = call(self.app(broken), "POST", "/api/ask", {"question": "Hi"}, headers=[(b"accept", b"text/event-stream")])
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body.decode()[len("data: "):]), {"type": "error", "message": "The model could not answer. Try again in a moment."})
        # Refusals before the stream stay plain answers
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": ""}, headers=[(b"accept", b"text/event-stream")])[0], 422)

    def test_the_choice_of_the_model(self):
        def named(name):
            seen = []

            def ask(*, system, messages, tools):  # noqa: ARG001
                seen.append(messages[-1]["content"])
                return f"{name} answers."
            ask.seen = seen
            return ask

        fast, deep = named("Fast"), named("Deep")
        app = create_chat_app(self.engine, {"Fast": fast, "Deep": deep}, caller=lambda request: Caller(rights=None))
        # The page offers the names, the first one by default, in place of the name of the model
        page = call(app, "GET", "/")[2].decode()
        self.assertIn('"models": ["Fast", "Deep"]', page)
        self.assertIn('"connected": true', page)
        # api/ask: the model named, the first without a name
        for body, expected in (({"question": "Hi"}, "Fast answers."), ({"question": "Hi", "model": "Deep"}, "Deep answers."),
                               ({"question": "Hi", "model": "Fast"}, "Fast answers.")):
            status, _, answer = call(app, "POST", "/api/ask", body)
            self.assertEqual(status, 200, answer)
            self.assertEqual(json.loads(answer)["parts"], [{"type": "text", "text": expected}])
        self.assertEqual((len(fast.seen), len(deep.seen)), (2, 1))
        for wrong in ("Slow", 3, None):
            status, _, answer = call(app, "POST", "/api/ask", {"question": "Hi", "model": wrong})
            self.assertEqual(status, 400, wrong)
            self.assertIn("send one of Fast, Deep, or none for Fast", json.loads(answer)["detail"])
        # One function: its name in the status, no choice; the name of the dict as it is
        alone = call(create_chat_app(self.engine, fast, caller=lambda request: Caller(rights=None)), "GET", "/")[2].decode()
        self.assertIn(r'"status": "\u003ci>\u003c/i>ask"', alone)
        self.assertNotIn('"models"', alone)
        self.assertIn(r"\u003c/i>Recorded", call(self.app(fast), "GET", "/")[2].decode())
        for model, error in (({}, TypeError), ({"": fast}, ValueError), ({"Fast": "not a model"}, TypeError), ("ask", TypeError)):
            with self.subTest(model=model), self.assertRaises(error):
                create_chat_app(self.engine, model, caller=lambda request: Caller(rights=None))

    def test_options_that_are_gone_say_what_to_write(self):
        def caller(request):
            return Caller(rights=None)

        for option, hint in (("system", "instructions="), ("context", "instructions="), ("host_tools", "tools="), ("name", 'model={"Name": ask}')):
            with self.subTest(option=option), self.assertRaisesRegex(TypeError, re.escape(hint)):
                create_chat_app(self.engine, None, caller=caller, **{option: "x"})
        # instructions: the instructions of the server, after those of the tools, which the model reads
        seen = []

        def model(*, system, messages, tools):  # noqa: ARG001
            seen.append(system)
            return "Done."

        app = create_chat_app(self.engine, model, caller=caller, instructions="The orders of the shop, since 2025.")
        self.assertEqual(call(app, "POST", "/api/ask", {"question": "Hi"})[0], 200)
        self.assertEqual(seen, [app.state.mcp.instructions])
        self.assertTrue(seen[0].startswith("Call describe_data first"), seen[0])
        # There is no Claude artifact in this page: a live dashboard is saved, and opens in the panel
        self.assertIn("There is no Claude artifact in this page.", seen[0])
        self.assertIn("save it with save_artifact, which the page opens in its panel", seen[0])
        # run_queries and save_artifact are decided by the chat app, not by tools=
        for name in ("run_queries", "save_artifact"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, f"^{name} is not named in tools: the chat app "):
                create_chat_app(self.engine, None, caller=caller, tools=["describe_data", name])
        self.assertTrue(seen[0].endswith("\n\nThe orders of the shop, since 2025."), seen[0])

    def test_refusals(self):
        self.assertEqual(call(self.app(None), "POST", "/api/ask", {"question": "Hello"})[0], 404)
        model = recorded_model([{"text": "Hi"}])
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": ""})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": "x" * 2001})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"question": "Hi", "history": [{"role": "nobody"}]})[0], 422)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/missing")[0], 404)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/..%2Fsecret")[0], 404)
        self.assertEqual(call(self.app(model), "POST", "/api/queries", {"queries": "no"})[0], 422)
        # A body that is not JSON, or not UTF-8: 400, with what to send (never a 500)
        for path in ("/api/ask", "/api/queries"):
            for body in (b"{not json", b'{"question": "\xff"}', b"\xff\xfe"):
                status, _, answer = call(self.app(model), "POST", path, body)
                self.assertEqual(status, 400, (path, body))
                self.assertEqual(json.loads(answer), {"detail": "The body is not JSON: send a JSON object, encoded in UTF-8."})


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
        answer = engine.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}, rights=None)
        self.assertTrue(answer["rows"])

    def test_the_command_says_what_is_wrong(self):
        for argv in (["--model", "no_colon"], ["--model", "json:nothing_here", "--data", str(DATA / "orders.csv")], []):
            stderr = io.StringIO()
            with redirect_stderr(stderr):
                self.assertEqual(main(argv), 1)
            self.assertTrue(stderr.getvalue().strip())


if __name__ == "__main__":
    unittest.main()
