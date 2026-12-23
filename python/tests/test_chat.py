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
import shutil
import subprocess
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

    from bi_components import (Artifact, Caller, Conversation, FileSystemArtifactStore, FileSystemConversationStore, MemoryArtifactStore,
                               MemoryConversationStore, MemorySkillStore, Skill)
    from bi_components import Policy, __version__ as VERSION
    from bi_components.errors import Forbidden, Invalid
    from bi_components.testing import recorded_model
    from bi_components.chat import _guess_measures as guess_measures, _load_engine as load_engine, _main as main, create_chat_app
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None

DATA = ROOT / "docs" / "examples" / "data"
MEASURES = ROOT / "docs" / "examples" / "server" / "engines" / "measures.yaml"
FROZEN = '<bar-chart table="$q1" by="country" measure="revenue"></bar-chart>'
LIVE = '<bar-chart measure="revenue" by="country"></bar-chart>'
SCRIPT = '<script src="https://cdn.jsdelivr.net/npm/bi-components@1.20.0/dist/bi-components.js" defer></script>\n'


def call(app, method: str, path: str, body=None, headers=()) -> tuple[int, dict, bytes]:
    """One request to the ASGI app: its status, headers and body (all of it, when it streams). `body`: JSON, or bytes
    sent as they are."""
    payload = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else b""
    path, _, query = path.partition("?")
    scope = {"type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"}, "http_version": "1.1", "method": method, "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": query.encode(), "root_path": "", "server": ("test", 80),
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

    def app(self, model, rights=lambda request: None, **options):
        return create_chat_app(self.engine, {"Recorded": model} if model else None, caller=lambda request: Caller(rights=rights(request), artifacts=self.store), **options)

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
            status, _, body = call(self.app(model, rights), "POST", "/api/ask", {"contract": 2, "question": "By country?"}, headers=[(b"x-country", country.encode())])
            self.assertEqual(status, 200, body)
            read = json.dumps(json.loads(body)["history"])
            self.assertIn(country, read)
            self.assertNotIn("Spain" if country == "France" else "France", read)

    def test_the_caller_reads_what_the_page_sent_with_the_question_or_the_queries(self):
        # body() of createChat goes with each question and each query (who is looking, the engine...): the JSON body is
        # request.state.body when caller(request) runs, on api/ask and api/queries; on the other routes, there is none
        seen = []

        def caller(request):
            body = getattr(request.state, "body", None)
            seen.append((request.url.path, body.get("country") if isinstance(body, dict) else body))
            country = body.get("country") if isinstance(body, dict) else None
            return Caller(rights={"country": [country]} if country else None, artifacts=self.store)

        query = {"q1": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}
        model = recorded_model([{"text": "Read."}])
        app = create_chat_app(self.engine, model, caller=caller)
        status, _, body = call(app, "POST", "/api/queries", {"queries": query, "country": "Spain"})
        self.assertEqual(status, 200, body)
        self.assertEqual({row["country"] for row in json.loads(body)["answers"]["q1"]["rows"]}, {"Spain"})
        self.assertEqual(call(app, "POST", "/api/ask", {"contract": 2, "question": "Revenue?", "country": "France"})[0], 200)
        self.assertEqual(call(app, "GET", "/api/artifacts")[0], 200)
        self.assertEqual(seen, [("/api/queries", "Spain"), ("/api/ask", "France"), ("/api/artifacts", None)])

    def test_the_caller_is_read_once_per_request(self):
        made = []

        def caller(request):
            made.append(request.url.path)
            return Caller(rights=None, user="ana", artifacts=self.store)

        model = recorded_model([
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"]}}]},
            {"calls": [{"name": "save_artifact", "arguments": {"title": "Countries", "html": SCRIPT + LIVE}}]},
            {"text": "Done."},
        ])
        app = create_chat_app(self.engine, model, caller=caller)
        status, _, body = call(app, "POST", "/api/ask", {"contract": 2, "question": "By country?"})
        self.assertEqual(status, 200, body)
        self.assertEqual(made, ["/api/ask"])   # three tools, one caller
        saved = [part for part in json.loads(body)["parts"] if part["type"] == "artifact"][0]
        self.assertEqual(self.store.get(saved["id"]).owner, "ana")
        # Kept without the line that loads the library, if the model writes it all the same
        self.assertEqual((saved["html"], self.store.get(saved["id"]).html), (LIVE, LIVE))
        # Something else than a Caller: refused at once
        with self.assertRaises(TypeError):
            call(create_chat_app(self.engine, None, caller=lambda request: {"country": ["France"]}), "POST", "/api/queries", {"queries": {}})

    def test_the_page_mounts_the_kit_with_the_library_of_the_package(self):
        status, _, body = call(self.app(None), "GET", "/")
        page = body.decode()
        self.assertEqual(status, 200)
        # Every address of the page starts at the path of the app, never at the address of the page
        self.assertIn(f'href="/static/{VERSION}/chat.css"', page)
        self.assertIn('const base = "/";', page)
        self.assertIn(f"await import(`${{base}}static/{VERSION}/bi-components-chat.js`)", page)
        # Its settings are those of api/settings, read by the page as the page of a host reads them
        self.assertIn("await createClient({ api: `${base}api` }).settings()", page)
        self.assertIn("createChat(root, { api: `${base}api`, sidebar: true, ...settings })", page)  # New chat, the conversations, the artifacts and the skills of the caller
        self.assertNotIn("newChatButton", page)  # gone: no + in the composer
        # In English unless lang= says otherwise: the frames of the visuals and of the dashboards follow it
        self.assertIn('<html lang="en">', page)
        self.assertIn('<html lang="fr">', call(self.app(None, lang="fr"), "GET", "/")[2].decode())
        with self.assertRaisesRegex(TypeError, "lang is the language of the page"):
            self.app(None, lang="fr\" onload=")
        # The same page at each address of the kit: a new conversation, a conversation, an artifact, a skill
        for address in ("/new", "/chat/c-1", "/artifact/a-1", "/skill/s-1"):
            self.assertEqual(call(self.app(None), "GET", address)[2].decode(), page)
        # Any other address a browser opens is the page too; an unknown one of the API or of a file is not found
        browser = [(b"accept", b"text/html,*/*;q=0.8")]
        for address in ("/library", "/chat/c-1/more", "/any/where"):
            self.assertEqual(call(self.app(None), "GET", address, headers=browser)[2].decode(), page, address)
            self.assertEqual(call(self.app(None), "GET", address)[0], 404, address)
        for address in ("/api/nothing", "/api", "/static/nothing.js", "/bundle/nothing.js"):
            self.assertEqual(call(self.app(None), "GET", address, headers=browser)[0], 404, address)
        self.assertEqual(call(self.app(None), "POST", "/library", {}, headers=browser)[0], 405)
        status, headers, body = call(self.app(None), "GET", "/api/settings")
        self.assertEqual((status, headers["cache-control"]), (200, "no-cache"))
        self.assertEqual(json.loads(body), {"contract": 2, "title": "BI Components chat", "models": [], "history": {"base": "/"}, "quota": True,
                                            "note": "The model calls the tools of the MCP server: frozen visuals in the thread, live dashboards in the panel."})
        status, headers, _ = call(self.app(None), "GET", f"/static/{VERSION}/bi-components-chat.js")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("access-control-allow-origin"), "*")
        self.assertEqual(headers["cache-control"], "public, max-age=31536000, immutable")
        # A page opened before an update: the file of this version, not kept. Without a version: refused, with the address
        status, headers, _ = call(self.app(None), "GET", "/static/1.0.0/layout.css")
        self.assertEqual((status, headers["cache-control"]), (200, "no-store"))
        status, headers, body = call(self.app(None), "GET", "/static/chat.css")
        self.assertEqual((status, "immutable" in headers.get("cache-control", "")), (404, False))
        self.assertIn(f"static/{VERSION}/chat.css".encode(), body)
        for path in (f"/static/{VERSION}/nothing.js", f"/static/{VERSION}/../../chat.py", f"/static/{VERSION}/"):
            self.assertEqual(call(self.app(None), "GET", path)[0], 404, path)

    def test_ask_runs_the_loop_and_answers_parts(self):
        model = recorded_model([
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"calls": [{"name": "show_dashboard", "arguments": {"title": "By country", "html": FROZEN}}]},
            {"calls": [{"name": "save_artifact", "arguments": {"title": "Countries", "html": LIVE}}]},
            {"text": "France leads."},
        ])
        status, _, body = call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "Revenue by country?", "history": []})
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
        status, _, body = call(app, "POST", "/api/ask", {"contract": 2, "question": "A dashboard by country?"})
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
        status, headers, body = call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "Revenue by country?"}, headers=[(b"accept", b"text/event-stream")])
        self.assertEqual(status, 200, body)
        self.assertTrue(headers["content-type"].startswith("text/event-stream"))
        self.assertEqual((headers["cache-control"], headers["x-accel-buffering"]), ("no-cache", "no"))
        events = [json.loads(line[len("data: "):]) for line in body.decode().split("\n\n") if line]
        self.assertEqual([event["type"] for event in events], ["text", "tool_call", "part", "text", "done"])
        self.assertEqual([part["type"] for part in events[-1]["parts"]], ["text", "tool", "text"])
        # An error once the answer has started: an event, never the error itself
        def broken(**_):
            raise RuntimeError("secret detail")
        status, _, body = call(self.app(broken), "POST", "/api/ask", {"contract": 2, "question": "Hi"}, headers=[(b"accept", b"text/event-stream")])
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body.decode()[len("data: "):]), {"contract": 2, "type": "error", "message": "The model could not answer. Try again in a moment."})
        # Refusals before the stream stay plain answers
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": ""}, headers=[(b"accept", b"text/event-stream")])[0], 422)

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
        # The page offers the names, the first one by default, in place of the name of the model (api/settings)
        self.assertEqual(json.loads(call(app, "GET", "/api/settings")[2])["models"], ["Fast", "Deep"])
        # api/ask: the model named, the first without a name
        for body, expected in (({"contract": 2, "question": "Hi"}, "Fast answers."), ({"contract": 2, "question": "Hi", "model": "Deep"}, "Deep answers."),
                               ({"contract": 2, "question": "Hi", "model": "Fast"}, "Fast answers.")):
            status, _, answer = call(app, "POST", "/api/ask", body)
            self.assertEqual(status, 200, answer)
            self.assertEqual(json.loads(answer)["parts"], [{"type": "text", "text": expected}])
        self.assertEqual((len(fast.seen), len(deep.seen)), (2, 1))
        for wrong in ("Slow", 3, None):
            status, _, answer = call(app, "POST", "/api/ask", {"contract": 2, "question": "Hi", "model": wrong})
            self.assertEqual(status, 400, wrong)
            self.assertIn("send one of Fast, Deep, or none for Fast", json.loads(answer)["detail"])
        # One function: its name, shown as the status; the name of the dict as it is
        alone = call(create_chat_app(self.engine, fast, caller=lambda request: Caller(rights=None)), "GET", "/api/settings")[2]
        self.assertEqual(json.loads(alone)["models"], ["ask"])
        self.assertEqual(json.loads(call(self.app(fast), "GET", "/api/settings")[2])["models"], ["Recorded"])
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
        self.assertEqual(call(app, "POST", "/api/ask", {"contract": 2, "question": "Hi"})[0], 200)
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

    def test_a_question_of_another_contract_or_of_none_is_refused(self):
        # The question of a page of another version: 400, which names both contracts and what to load, before the model
        seen = []

        def model(**request):
            seen.append(request)
            return "Done."

        for body, said in (({"question": "Hi"}, 'This question has no contract: this server reads contract 2. Load the page of the version of BI Components of the server, or send "contract": 2'),
                           ({"contract": 1, "question": "Hi"}, "This question is of contract 1: this server reads contract 2. Load the page"),
                           ({"contract": "2", "question": "Hi"}, 'This question is of contract "2"'), ([1], "This question has no contract")):
            for accept in ((), ((b"accept", b"text/event-stream"),)):
                with self.subTest(body=body, accept=accept):
                    status, _, answer = call(self.app(model), "POST", "/api/ask", body, headers=accept)
                    self.assertEqual(status, 400, answer)
                    self.assertIn(said, json.loads(answer)["detail"])
        self.assertEqual(seen, [])
        # The answer carries it: the JSON, and every event of the stream
        status, _, answer = call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "Hi"})
        self.assertEqual((status, json.loads(answer)["contract"]), (200, 2))
        _, _, answer = call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "Hi"}, headers=[(b"accept", b"text/event-stream")])
        events = [json.loads(line[len("data: "):]) for line in answer.decode().split("\n\n") if line]
        self.assertEqual([(event["contract"], event["type"]) for event in events], [(2, "text"), (2, "done")])

    def test_a_host_keeps_every_route_with_a_page_of_its_own(self):
        # A host declares its own page at /, new, chat/{id} and artifact/{id} before it mounts the app of the kit: every
        # other route is the kit's, bundle/ too
        from starlette.applications import Starlette
        from starlette.responses import HTMLResponse
        from starlette.routing import Mount, Route

        kit = self.app(recorded_model([{"text": "Hi"}]))
        shell = lambda request: HTMLResponse("<p>The shell of the host</p>")
        host = Starlette(routes=[*(Route(path, shell) for path in ("/", "/new", "/chat/{id}", "/artifact/{id}")), Mount("/", app=kit)])
        for address in ("/", "/new", "/chat/c-1", "/artifact/a-1"):
            self.assertEqual(call(host, "GET", address)[2], b"<p>The shell of the host</p>")
        self.assertEqual(json.loads(call(host, "GET", "/api/settings")[2])["contract"], 2)
        self.assertEqual(call(host, "POST", "/api/ask", {"contract": 2, "question": "Hi"})[0], 200)
        self.assertEqual(call(host, "GET", f"/static/{VERSION}/bi-components-chat.js")[0], 200)
        # A version of an artifact: ?version=, the latest without it
        first = self.store.save(Artifact(html=LIVE, title="Countries"))
        self.store.save(Artifact(html=FROZEN, title="Countries", id=first.id))
        self.assertEqual(json.loads(call(host, "GET", f"/api/artifacts/{first.id}?version=1")[2])["html"], LIVE)
        self.assertEqual(json.loads(call(host, "GET", f"/api/artifacts/{first.id}")[2])["version"], 2)
        for wrong in ("0", "x", "-1"):
            self.assertEqual(call(host, "GET", f"/api/artifacts/{first.id}?version={wrong}")[0], 400)
        self.assertEqual(call(host, "GET", f"/api/artifacts/{first.id}?version=9")[0], 404)

    def test_page_serves_the_page_of_the_host_wherever_the_kit_serves_its_own(self):
        from starlette.responses import PlainTextResponse

        browser = [(b"accept", b"text/html")]
        async def later(request):
            return f"<p>{request.url.path}</p>"
        for page, expected in (("<p>Mine</p>", lambda path: "<p>Mine</p>"), (lambda request: f"<p>{request.url.path}</p>", lambda path: f"<p>{path}</p>"),
                               (later, lambda path: f"<p>{path}</p>"), (lambda request: PlainTextResponse("Sign in", 401), lambda path: "Sign in")):
            app = create_chat_app(self.engine, None, caller=lambda request: Caller(), page=page)
            for path in ("/", "/new", "/chat/c-1", "/artifact/a-1", "/library"):
                self.assertEqual(call(app, "GET", path, headers=browser)[2].decode(), expected(path))
            self.assertEqual(call(app, "GET", "/api/settings")[0], 200)
        for wrong in (Path("page.html"), "page.html", 3):
            with self.assertRaisesRegex(TypeError, "page is the HTML of your page"):
                create_chat_app(self.engine, None, caller=lambda request: Caller(), page=wrong)

    def test_mounted_under_a_path_every_address_starts_there(self):
        from starlette.applications import Starlette
        from starlette.routing import Mount

        host = Starlette(routes=[Mount("/tools/chat", app=self.app(None))])
        page = call(host, "GET", "/tools/chat/chat/c-1")[2].decode()
        self.assertIn(f'href="/tools/chat/static/{VERSION}/chat.css"', page)
        self.assertIn('const base = "/tools/chat/";', page)
        for address in ("/tools/chat/", "/tools/chat/new", "/tools/chat/artifact/a-1"):
            self.assertEqual(call(host, "GET", address)[2].decode(), page)
        self.assertEqual(json.loads(call(host, "GET", "/tools/chat/api/settings")[2])["history"], {"base": "/tools/chat/"})
        self.assertEqual(call(host, "GET", f"/tools/chat/static/{VERSION}/bi-components-chat.js")[0], 200)

    def test_an_artifact_says_the_conversation_that_holds_it(self):
        saved = self.store.save(Artifact(html=LIVE, title="Countries"))
        alone = self.store.save(Artifact(html=LIVE, title="Alone"))
        conversations = MemoryConversationStore()
        conversations.save(Conversation(id="c-1", title="By country", messages=[
            {"role": "user", "text": "Revenue?"},
            {"role": "assistant", "parts": [{"type": "artifact", "id": saved.id, "version": 1, "title": "Countries", "html": LIVE}]},
        ], artifacts=[{"id": saved.id, "version": 1}]))
        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, artifacts=self.store, conversations=conversations))
        self.assertEqual(json.loads(call(app, "GET", f"/api/artifacts/{saved.id}")[2])["conversation"], {"id": "c-1", "title": "By country"})
        self.assertIsNone(json.loads(call(app, "GET", f"/api/artifacts/{alone.id}")[2])["conversation"])

    def test_refusals(self):
        self.assertEqual(call(self.app(None), "POST", "/api/ask", {"contract": 2, "question": "Hello"})[0], 404)
        model = recorded_model([{"text": "Hi"}])
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": ""})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "x" * 2001})[0], 422)
        self.assertEqual(call(self.app(model), "POST", "/api/ask", {"contract": 2, "question": "Hi", "history": [{"role": "nobody"}]})[0], 422)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/missing")[0], 404)
        self.assertEqual(call(self.app(model), "GET", "/api/artifacts/..%2Fsecret")[0], 400)   # not an id
        self.assertEqual(call(self.app(model), "POST", "/api/queries", {"queries": "no"})[0], 422)
        # A body that is not JSON, or not UTF-8: 400, with what to send (never a 500)
        for path in ("/api/ask", "/api/queries"):
            for body in (b"{not json", b'{"question": "\xff"}', b"\xff\xfe"):
                status, _, answer = call(self.app(model), "POST", path, body)
                self.assertEqual(status, 400, (path, body))
                self.assertEqual(json.loads(answer), {"detail": "The body is not JSON: send a JSON object, encoded in UTF-8."})


@unittest.skipIf(duckdb is None, "starlette, fastmcp and duckdb are not installed")
class SidebarRoutesTest(unittest.TestCase):
    """The routes of the sidebar of the page: the conversations, the artifacts and the skills of the caller, each on
    the store of the caller (`Caller.conversations`, `.artifacts`, `.skills`), read once per request."""

    def setUp(self):
        self.engine = load_engine(measures=str(MEASURES), data=[str(DATA / "orders.csv")])
        self.conversations, self.artifacts = MemoryConversationStore(), MemoryArtifactStore()
        self.skills = MemorySkillStore([Skill.write("churn-analysis", "How to read churn", "Read the churn by month.", id="churn")])
        self.callers = []

        def caller(request):
            self.callers.append(request.url.path)
            return Caller(rights=None, artifacts=self.artifacts, skills=self.skills, conversations=self.conversations)

        self.app = create_chat_app(self.engine, None, caller=caller)

    def json(self, method, path, body=None, status=200):
        code, _, answer = call(self.app, method, path, body)
        self.assertEqual(code, status, answer)
        return json.loads(answer)

    def saved(self, title="Revenue", **more):
        return {"contract": 2, "title": title, "model": None, "history": [{"role": "user", "content": "Revenue?"}, {"role": "assistant", "content": "Here."}],
                "messages": [{"role": "user", "text": "Revenue?"}, {"role": "assistant", "parts": [
                    {"type": "text", "text": "Here."}, {"type": "artifact", "id": "a1", "version": 2, "title": "Revenue", "html": LIVE}]}], **more}

    def test_shared_transferred_and_restored(self):
        who = {"user": "ana@x.com"}

        class Rules(Policy):
            def validate_share(self, person, obj, principal, level):
                if principal == "out@x.com":
                    raise Invalid("This person cannot open the app")

            def directory(self, person, query):
                return [{"id": "sales", "label": "Sales team", "kind": "group", "secret": "x"}]

        self.app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, artifacts=self.artifacts, skills=self.skills, policy=Rules(), **who))
        saved = self.artifacts.save(Artifact(html="1", title="Sales", author="ana@x.com"))
        base = f"/api/artifacts/{saved.id}"
        self.assertEqual(self.json("GET", f"{base}/sharing"), {
            "owner": "ana@x.com", "shares": [], "actions": ["view", "edit", "restore", "delete", "share", "transfer"], "directory": True,
            "levels": [{"id": "edit", "label": "Editor"}, {"id": "read", "label": "Reader"}]})
        self.assertEqual(self.json("GET", "/api/directory?q=sal"), {"entries": [{"id": "sales", "label": "Sales team", "kind": "group"}]})
        shared = self.json("POST", f"{base}/sharing", {"principal": "bob@x.com", "level": "read"})
        self.assertEqual(shared["shares"], [{"principal": "bob@x.com", "level": "read", "label": "", "kind": ""}])
        self.assertEqual(self.json("POST", f"{base}/sharing", {"principal": "out@x.com", "level": "read"}, 400)["detail"], "This person cannot open the app")
        self.assertIn("The body is", self.json("POST", f"{base}/sharing", {"principal": "bob@x.com"}, 400)["detail"])
        who["user"] = "bob@x.com"   # a reader: seen, neither changed nor told whom it is shared with
        listed = self.json("GET", "/api/artifacts")["artifacts"][0]
        self.assertEqual((listed["actions"], "shares" in listed), (["view"], False))
        self.json("GET", f"{base}/sharing", status=403)
        self.json("POST", f"{base}/versions", {"version": 1, "expected_version": 1}, 403)
        who["user"] = "eve@x.com"
        for method, path, body in (("GET", base, None), ("GET", f"{base}/versions", None), ("GET", f"{base}/sharing", None), ("PUT", f"{base}/sharing", {"owner": "eve@x.com"})):
            self.json(method, path, body, 404)
        who["user"] = "ana@x.com"
        self.artifacts.save(Artifact(html="2", title="Sales", id=saved.id, author="bob@x.com"))
        late = self.json("POST", f"{base}/versions", {"version": 1, "expected_version": 1}, 409)
        self.assertEqual((late["latest"]["version"], late["latest"]["author"]), (2, "bob@x.com"))
        again = self.json("POST", f"{base}/versions", {"version": 1, "expected_version": 2})
        self.assertEqual([one["author"] for one in again["versions"]], ["ana@x.com", "bob@x.com", "ana@x.com"])
        self.assertEqual(self.json("DELETE", f"{base}/sharing?principal=bob%40x.com")["shares"], [])
        self.assertEqual(self.json("PUT", f"{base}/sharing", {"owner": "bob@x.com"}), {"actions": ["view", "edit", "restore"]})
        self.assertEqual(self.artifacts.get(saved.id).owner, "bob@x.com")
        self.assertEqual(call(self.app, "GET", "/api/conversations/x/sharing", None)[0], 404)
        self.json("GET", "/api/skills/churn/sharing", status=403)   # saved with nobody signed in: not shared

    def test_a_conversation_saved_listed_opened_renamed_and_deleted(self):
        self.assertEqual(self.json("GET", "/api/conversations"), {"conversations": [], "next_cursor": None})
        answer = self.json("PUT", "/api/conversations/c1", self.saved())
        self.assertEqual((answer["id"], answer["title"]), ("c1", "Revenue"))
        kept = self.conversations.get("c1")
        self.assertEqual(kept.artifacts, [{"id": "a1", "version": 2}])          # linked from its parts
        self.assertEqual((kept.history[0], kept.model, kept.metadata), ({"role": "user", "content": "Revenue?"}, None, {}))
        self.assertEqual(kept.to_dict()["contract"], 2)
        opened = self.json("GET", "/api/conversations/c1")
        self.assertEqual({key: opened[key] for key in ("contract", "id", "title", "model")}, {"contract": 2, "id": "c1", "title": "Revenue", "model": None})
        self.assertEqual(opened["messages"], self.saved()["messages"])
        self.assertEqual(opened["history"], self.saved()["history"])
        # Saved again after the next answer: replaced, never a copy; its date of creation kept
        self.json("PUT", "/api/conversations/c1", self.saved("Revenue by country", model="Fast"))
        self.assertEqual(self.json("GET", "/api/conversations/c1")["created_at"], opened["created_at"])
        listed = self.json("GET", "/api/conversations")["conversations"]
        self.assertEqual([(item["id"], item["title"], item["message_count"]) for item in listed], [("c1", "Revenue by country", 2)])
        # Renamed: nothing else changes
        self.assertEqual(self.json("PATCH", "/api/conversations/c1", {"title": "  Sales\n by   country "})["title"], "Sales by country")
        self.assertEqual(self.conversations.get("c1").messages, self.saved()["messages"])
        self.json("PATCH", "/api/conversations/c1", {"title": "  "}, status=400)
        self.json("PATCH", "/api/conversations/nobody", {"title": "Sales"}, status=404)
        # Deleted
        self.assertEqual(self.json("DELETE", "/api/conversations/c1"), {"deleted": True})
        self.json("DELETE", "/api/conversations/c1", status=404)
        self.json("GET", "/api/conversations/c1", status=404)
        self.assertEqual(self.callers.count("/api/conversations/c1"), 9)   # one caller per request

    def test_the_list_is_paged_as_the_store_pages(self):
        for number in range(5):
            self.conversations.save(Conversation(id=f"c{number}", title=f"C{number}"))
        first = self.json("GET", "/api/conversations?limit=2")
        self.assertEqual([item["id"] for item in first["conversations"]], ["c4", "c3"])
        second = self.json("GET", f"/api/conversations?limit=2&cursor={first['next_cursor']}")
        self.assertEqual([item["id"] for item in second["conversations"]], ["c2", "c1"])
        for query in ("limit=0", "limit=x", "limit=1000", "cursor=abc"):
            self.assertIn("detail", self.json("GET", f"/api/conversations?{query}", status=400))

    def test_what_a_page_saves_is_checked(self):
        for body, said in ((self.saved(contract=None), "contract none"), ({**self.saved(), "contract": 1}, "contract 1"),
                           ({k: v for k, v in self.saved().items() if k != "contract"}, "contract none"),
                           (self.saved(messages=[{"text": "no role"}]), "role"), (self.saved(history=[{"role": "robot"}]), "history"),
                           (self.saved(title=3), "title"), (self.saved(engine="x"), "not engine"), ([1], "contract")):
            self.assertIn(said, self.json("PUT", "/api/conversations/c1", body, status=400)["detail"])
        self.assertIn("not JSON", self.json("PUT", "/api/conversations/c1", b"{nope", status=400)["detail"])
        for bad in ("UPPER", "a%2Fb", "-a", "x" * 129):
            self.json("PUT", f"/api/conversations/{bad}", self.saved(), status=400)
            self.json("GET", f"/api/conversations/{bad}", status=400)
        self.json("PUT", "/api/conversations/git.weekly-review", self.saved())   # a dot is fine
        big = self.saved(messages=[{"role": "user", "text": "x" * (2 * 1024 * 1024)}])
        self.json("PUT", "/api/conversations/c1", big, status=413)

    def test_a_stored_conversation_of_another_contract_is_refused_with_what_to_do(self):
        with tempfile.TemporaryDirectory() as folder:
            store = FileSystemConversationStore(folder)
            (Path(folder) / "old.json").write_text(json.dumps({"id": "old", "title": "Old", "messages": []}))
            app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, conversations=store))
            status, _, body = call(app, "GET", "/api/conversations/old")
            self.assertEqual(status, 400)
            self.assertIn("saved with contract none: this version of BI Components reads contract 2", json.loads(body)["detail"])

    def test_the_artifacts_and_the_skills_of_the_caller(self):
        loose = self.artifacts.save(Artifact(html=LIVE, title="Alone"))
        linked = self.artifacts.save(Artifact(html=LIVE, title="In a conversation"))
        self.json("PUT", "/api/conversations/c1", self.saved(messages=[{"role": "assistant", "parts": [{"type": "artifact", "id": linked.id, "version": 1, "title": "In", "html": LIVE}]}]))
        listed = self.json("GET", "/api/artifacts")
        self.assertEqual([(item["id"], item["title"], item["conversation"]) for item in listed["artifacts"]],
                         [(linked.id, "In a conversation", {"id": "c1", "title": "Revenue"}), (loose.id, "Alone", None)])
        self.assertNotIn("html", listed["artifacts"][0])
        self.assertEqual(len(self.json("GET", "/api/artifacts?limit=1")["artifacts"]), 1)
        self.assertEqual(self.json("GET", f"/api/artifacts/{loose.id}")["html"], LIVE)
        self.json("GET", "/api/artifacts/NOT-AN-ID", status=400)
        self.json("GET", "/api/artifacts/missing", status=404)
        skills = self.json("GET", "/api/skills")["skills"]
        self.assertEqual([(item["id"], item["name"], item["description"]) for item in skills], [("churn", "churn-analysis", "How to read churn")])
        skill = self.json("GET", "/api/skills/churn")
        self.assertEqual(skill["body"], "Read the churn by month.")
        self.assertEqual(skill["actions"], ["view", "edit", "delete"])   # what the caller may do with it, as their policy says
        self.assertTrue(skill["markdown"].startswith("---\nname: churn-analysis"))
        self.json("GET", "/api/skills/missing", status=404)
        self.json("GET", "/api/skills/Bad%20id", status=400)

    def test_the_metadata_of_the_host_is_kept_as_it_is_listed_and_given_back(self):
        """A free JSON object of the host, saved with the conversation (PUT, PATCH), given in the list and when it opens;
        never read by the kit. 16 KB at most, an object only."""
        scope = {"account": "acc-42", "scope": {"regions": ["west"], "since": None}, "label": "Compte été"}
        self.json("PUT", "/api/conversations/c1", self.saved(metadata=scope))
        self.assertEqual(self.conversations.get("c1").metadata, scope)
        self.assertEqual(self.json("GET", "/api/conversations/c1")["metadata"], scope)
        listed = self.json("GET", "/api/conversations")["conversations"][0]
        self.assertEqual(listed["metadata"], scope)
        # Without it: {}; PATCH replaces it, the rest unchanged
        self.json("PUT", "/api/conversations/c2", self.saved())
        self.assertEqual(self.json("GET", "/api/conversations/c2")["metadata"], {})
        self.json("PATCH", "/api/conversations/c1", {"metadata": {"account": "acc-7"}})
        opened = self.json("GET", "/api/conversations/c1")
        self.assertEqual((opened["metadata"], opened["title"], opened["messages"]), ({"account": "acc-7"}, "Revenue", self.saved()["messages"]))
        self.json("PATCH", "/api/conversations/c1", {"title": "Sales", "metadata": {}})
        self.assertEqual((self.conversations.get("c1").title, self.conversations.get("c1").metadata), ("Sales", {}))
        # Refused: not an object, too large, a PATCH of something else
        for body, said in ((self.saved(metadata=[1]), "metadata is a JSON object of the host ({} for none), not list"),
                           (self.saved(metadata="acc-42"), "not str"),
                           (self.saved(metadata={"blob": "x" * (16 * 1024)}), "at most 16 KB")):
            self.assertIn(said, self.json("PUT", "/api/conversations/c1", body, status=400)["detail"])
        self.assertIn("at most 16 KB", self.json("PATCH", "/api/conversations/c1", {"metadata": {"blob": "é" * 9000}}, status=400)["detail"])
        for body in ({}, {"messages": []}, {"metadata": None}):
            self.json("PATCH", "/api/conversations/c1", body, status=400)
        self.json("PUT", "/api/conversations/c1", self.saved(metadata={"blob": "x" * (16 * 1024 - 20)}))   # 16 KB fits

    def test_the_list_of_artifacts_gives_their_outline_outputs_and_conversation(self):
        html = '<score-card measure="revenue"></score-card><score-card measure="orders"></score-card><line-chart measure="revenue" time="month"></line-chart><output-email></output-email>'
        saved = self.artifacts.save(Artifact(html=html, title="Weekly"))
        self.json("PUT", "/api/conversations/c1", self.saved(messages=[{"role": "assistant", "parts": [{"type": "artifact", "id": saved.id, "version": 1, "title": "W", "html": html}]}]))
        item = self.json("GET", "/api/artifacts")["artifacts"][0]
        self.assertEqual((item["outline"], item["outputs"], item["conversation"]), ([["kpi", "kpi"], ["line"]], ["email"], {"id": "c1", "title": "Revenue"}))
        # Its versions, as ?version= takes them
        self.artifacts.save(Artifact(html=LIVE, title="Weekly", id=saved.id))
        opened = self.json("GET", f"/api/artifacts/{saved.id}?version=1")
        self.assertEqual((opened["version"], [one["version"] for one in opened["versions"]]), (1, [1, 2]))
        self.assertEqual(self.json("GET", f"/api/artifacts/{saved.id}?version={opened['versions'][-1]['version']}")["html"], LIVE)
        self.assertEqual(self.json("GET", "/api/artifacts")["artifacts"][0]["outline"], [["bar"]])   # the latest version's

    def test_a_skill_is_deleted_in_a_layer_the_caller_may_write(self):
        from bi_components import LayeredSkillStore

        certified = MemorySkillStore([Skill.write("cohorts", "Cohorts", "Read cohorts.", id="cohorts")], read_only=True)
        own = MemorySkillStore([Skill.write("mine", "Mine", "Mine.", id="mine")])
        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, skills=LayeredSkillStore(certified, own)))
        status, _, body = call(app, "DELETE", "/api/skills/cohorts")
        self.assertEqual((status, json.loads(body)["detail"]), (403, "This skill is read-only"))
        self.assertEqual(call(app, "DELETE", "/api/skills/mine")[:3:2], (200, b'{"deleted":true}'))
        self.assertIsNone(own.get("mine"))
        self.assertEqual(call(app, "DELETE", "/api/skills/mine")[0], 404)
        self.assertEqual(call(app, "DELETE", "/api/skills/Bad%20id")[0], 400)
        read_only = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, skills=certified))
        self.assertEqual(call(read_only, "DELETE", "/api/skills/cohorts")[0], 403)
        self.assertEqual(call(create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None)), "DELETE", "/api/skills/mine")[0], 404)

    def test_what_the_model_receives_for_whoever_asks(self):
        """GET api/model-input: the system prompt and the tools, as api/ask gives them to the model (the same code),
        the skills of the caller in the prompt."""
        from bi_components.mcp import TOOLS

        seen = []

        def ask(*, system, messages, tools):
            seen.append({"system": system, "tools": tools})
            return "Done."

        stores = {"ana": MemorySkillStore([Skill.write("churn-analysis", "How to read churn", "Read.", id="churn")]), "bob": MemorySkillStore()}
        app = create_chat_app(self.engine, ask, tools=TOOLS, instructions="The orders of the shop.",
                              caller=lambda request: Caller(rights=None, skills=stores[request.headers["x-user"]]))
        status, headers, body = call(app, "GET", "/api/model-input", headers=[(b"x-user", b"ana")])
        self.assertEqual(status, 200, body)
        given = json.loads(body)
        self.assertEqual(given["contract"], 2)
        self.assertEqual(headers["cache-control"], "no-cache")
        call(app, "POST", "/api/ask", {"contract": 2, "question": "Hi"}, headers=[(b"x-user", b"ana")])
        self.assertEqual({"system": given["system"], "tools": given["tools"]}, seen[0])
        self.assertIn("The orders of the shop.", given["system"])
        self.assertIn("churn-analysis (id: churn)", given["system"])
        self.assertEqual([tool["name"] for tool in given["tools"]],
                         ["describe_data", "bi_components_reference", "query_data", "show_dashboard", "get_skill", "save_skill", "save_artifact"])
        self.assertTrue(all(tool["description"] and tool["input_schema"]["type"] == "object" for tool in given["tools"]))
        # Another caller: their skills
        self.assertNotIn("churn-analysis", json.loads(call(app, "GET", "/api/model-input", headers=[(b"x-user", b"bob")])[2])["system"])
        # No model: what it would receive all the same
        self.assertEqual(call(create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None)), "GET", "/api/model-input")[0], 200)

    def test_a_caller_without_a_store_answers_404_saying_so(self):
        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None))
        for method, path in (("GET", "/api/conversations"), ("GET", "/api/conversations/c1"), ("PUT", "/api/conversations/c1"),
                             ("PATCH", "/api/conversations/c1"), ("DELETE", "/api/conversations/c1"), ("GET", "/api/artifacts"),
                             ("GET", "/api/skills"), ("GET", "/api/skills/churn"), ("DELETE", "/api/skills/churn")):
            status, _, body = call(app, method, path, self.saved() if method in ("PUT", "PATCH") else None)
            self.assertEqual(status, 404, (method, path))
            self.assertRegex(json.loads(body)["detail"], r"^No (conversation|artifact|skill) store: the host keeps no \w+ for this person")

    def test_the_store_says_who_may_do_what(self):
        class Theirs(MemoryConversationStore):
            def write(self, conversation):
                raise Forbidden("Not yours to write")

        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None, conversations=Theirs()))
        status, _, body = call(app, "PUT", "/api/conversations/c1", self.saved())
        self.assertEqual((status, json.loads(body)["detail"]), (403, "Not yours to write"))

    def test_the_caller_takes_a_conversation_store_only(self):
        with self.assertRaisesRegex(TypeError, "conversations is a ConversationStore"):
            Caller(rights=None, conversations={})
        self.assertIs(Caller(rights=None, conversations=self.conversations).conversations, self.conversations)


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



def bundle_folder(folder: Path, builtins=("score-card", "data-table")) -> Path:
    """What bi-components bundle writes in `folder`: a bundle (its code does not matter here), its manifest (the
    components of docs/examples/custom-components, read by Node, and the components of the library it holds) and a
    file it loads. And a file of the folder that is not the bundle's."""
    found = subprocess.run(["node", str(ROOT / "bin/bi-components.mjs"), "manifest", "--components", str(ROOT / "docs/examples/custom-components/components/index.js")],
                           capture_output=True, text=True, check=True)
    (folder / "bi-components-acme.js").write_text("/* the bundle */\n", encoding="utf-8")
    (folder / "bi-components-acme.manifest.json").write_text(json.dumps({**json.loads(found.stdout), "builtins": list(builtins)}), encoding="utf-8")
    (folder / "layout.css").write_text("/* layout */\n", encoding="utf-8")
    (folder / "secret.txt").write_text("not served", encoding="utf-8")
    return folder / "bi-components-acme.js"


@unittest.skipIf(duckdb is None or not shutil.which("node"), "starlette, fastmcp, duckdb and Node are needed")
class ChatBundleTest(unittest.TestCase):
    """create_chat_app(..., bundle=...): the page draws its visuals and its panel with a bundle of your own, which the
    app serves, and the server reads its manifest."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.bundle = bundle_folder(self.folder)
        self.engine = load_engine(measures=str(MEASURES), data=[str(DATA / "orders.csv")])

    def app(self, model=None, **options):
        store = MemoryArtifactStore()
        return create_chat_app(self.engine, {"Recorded": model} if model else None, caller=lambda request: Caller(rights=None, artifacts=store), **options)

    def test_the_page_gives_the_bundle_and_its_manifest_to_the_visuals_and_the_panel(self):
        # api/settings: what the page gives createChat, `visual` and `dashboard`, the page of a host too
        status, _, body = call(self.app(bundle=self.bundle), "GET", "/api/settings")
        self.assertEqual(status, 200)
        settings = json.loads(body)
        drawn = settings["visual"]
        self.assertEqual(settings["dashboard"], drawn)
        self.assertEqual(drawn["components"], "/bundle/bi-components-acme.js")
        self.assertEqual(drawn["bundle"]["builtins"], ["score-card", "data-table"])
        self.assertIn("my-target-bars", drawn["bundle"]["tags"])
        # Without a bundle: the library next to bi-components-chat.js, and no bundle/
        plain = json.loads(call(self.app(), "GET", "/api/settings")[2])
        self.assertNotIn("visual", plain)
        self.assertNotIn("dashboard", plain)
        self.assertEqual(call(self.app(), "GET", "/bundle/bi-components-acme.js")[0], 404)

    def test_the_app_serves_the_bundle_and_the_files_it_loads_and_nothing_else(self):
        app = self.app(bundle=self.bundle)
        for name, expected in [("bi-components-acme.js", 200), ("layout.css", 200), ("echarts.js", 404), ("secret.txt", 404),
                               ("bi-components-acme.manifest.json", 404), ("..%2Fsecret.txt", 404)]:
            with self.subTest(name=name):
                status, headers, body = call(app, "GET", f"/bundle/{name}")
                self.assertEqual(status, expected, body)
                if expected == 200:
                    self.assertEqual(headers.get("access-control-allow-origin"), "*")   # the sandboxed frames have no origin
        self.assertEqual(call(app, "GET", "/bundle/bi-components-acme.js")[2], b"/* the bundle */\n")

    def test_the_model_writes_the_components_of_the_bundle(self):
        model = recorded_model([
            {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
            {"calls": [{"name": "show_dashboard", "arguments": {"html": '<my-target-bars table="$q1" by="country" measure="revenue" targets="France:100000, *:50000"></my-target-bars>'}}]},
            {"calls": [{"name": "show_dashboard", "arguments": {"html": FROZEN}}]},
            {"text": "Done."},
        ])
        status, _, body = call(self.app(model, bundle=self.bundle), "POST", "/api/ask", {"contract": 2, "question": "Against the targets?", "history": []})
        self.assertEqual(status, 200, body)
        parts = json.loads(body)["parts"]
        self.assertEqual([part["type"] for part in parts], ["tool", "tool", "visual", "tool", "text"])
        self.assertIn("<my-target-bars", parts[2]["html"])
        # <bar-chart> is not in the bundle: refused, with what to write
        self.assertTrue(parts[3]["error"])
        self.assertIn("<bar-chart> is not available in this bundle", parts[3]["output"])

    def test_one_source_of_truth(self):
        manifest = self.folder / "bi-components-acme.manifest.json"
        with self.assertRaisesRegex(TypeError, "Give bundle= or components=, not both"):
            self.app(bundle=self.bundle, components=str(manifest))
        with self.assertRaisesRegex(ValueError, "components= is the manifest of a bundle \\(it has builtins\\): give the bundle itself, bundle="):
            self.app(components=str(manifest))
        (self.folder / "bi-components-other.js").write_text("", encoding="utf-8")
        for bundle, message in [
            (self.folder / "acme.js", "named bi-components-<name>.js"),
            (self.folder / "bi-components-host.js", "named bi-components-<name>.js"),
            (self.folder / "bi-components-missing.js", "no such file"),
            (self.folder / "bi-components-other.js", "its manifest, bi-components-other.manifest.json, is not beside it"),
        ]:
            with self.subTest(bundle=bundle.name), self.assertRaisesRegex(ValueError, re.escape(message)):
                self.app(bundle=bundle)
        page_components = {key: value for key, value in json.loads(manifest.read_text(encoding="utf-8")).items() if key != "builtins"}
        (self.folder / "bi-components-pages.js").write_text("", encoding="utf-8")
        (self.folder / "bi-components-pages.manifest.json").write_text(json.dumps(page_components), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "not the manifest of a bundle"):
            self.app(bundle=self.folder / "bi-components-pages.js")
        # The components of the pages (no builtins): as before
        self.app(components=page_components)

    def test_the_command_takes_the_bundle(self):
        stderr = io.StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(main(["--data", str(DATA / "orders.csv"), "--bundle", str(self.folder / "acme.js")]), 1)
        self.assertIn("named bi-components-<name>.js", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
