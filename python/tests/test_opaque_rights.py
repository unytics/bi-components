"""`rights` is opaque to the library: it hands them to the engine on every path and binds what it keeps to
`engine.rights_key(rights)`. Here an engine of one's own receives a user object, not a dict, through `Engine.answer`,
the MCP server, `Artifact.render`, the result store and `bi_components.streamlit`; the same engine without `rights_key`
fails at once; the engines that wrap engines give the key of those they wrap.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact, Caller, Engine, MeasuresEngine, MemoryResultStore, QueryError  # noqa: E402
from bi_components.errors import RenderError  # noqa: E402
from bi_components.measures import CombinedEngine  # noqa: E402
from bi_components.outputs._api import _renderer_command  # noqa: E402

try:
    import duckdb
except ImportError:  # pragma: no cover - the tests that read rows are skipped
    duckdb = None

try:
    import sqlglot
except ImportError:  # pragma: no cover
    sqlglot = None

try:
    from fastmcp import Client

    from bi_components.mcp import create_mcp_server
except ImportError:  # pragma: no cover
    Client = None

DATA = ROOT / "docs" / "examples" / "data"
SECRET = "a key of thirty-two characters, at least"
SEMANTIC = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}


class User:
    """What a host and its engine agree on: a user, with a token the library must never store in clear. Two users
    print the same, so that a key written with `str()` would mix them."""

    def __init__(self, name: str, countries: list[str] | None, token: str = "secret-token"):
        self.name, self.countries, self.token = name, countries, token

    def __str__(self) -> str:
        return "User"

    __repr__ = __str__


class UserEngine(Engine):
    """An engine whose rights are a `User`: the countries of the user bound the rows, a missing user is refused."""

    def __init__(self):
        connection = duckdb.connect(":memory:")
        connection.execute("create table orders as select * from read_csv(?)", [str(DATA / "orders.csv")])
        self.inner = MeasuresEngine({**json.loads((DATA / "measures.json").read_text()), "table": "orders"}, connection)
        self.received = []

    def capabilities(self):
        return self.inner.capabilities()

    def validation_options(self):
        return self.inner.validation_options()

    def query(self, spec, *, rights, options=None):
        self.received.append(rights)
        if not isinstance(rights, User):
            raise QueryError("Sign in to read the data")
        return self.inner.query(spec, rights=None if rights.countries is None else {"country": rights.countries}, options=options)

    def rights_key(self, rights):
        # The stable name of the user, hashed with its scope: deterministic, never the token
        return "user:" + hashlib.sha256(json.dumps([rights.name, rights.countries]).encode()).hexdigest()


class KeylessEngine(UserEngine):
    """The same engine, without a key of its own: the default of `Engine` refuses a user object."""

    rights_key = Engine.rights_key


def has_renderer() -> bool:
    try:
        _renderer_command()
        return True
    except RenderError:
        return False


def run(mcp, steps):
    async def main():
        async with Client(mcp) as client:
            return await steps(client)
    return asyncio.run(main())


def call(mcp, name, arguments):
    return run(mcp, lambda client: client.call_tool_mcp(name, arguments))


class DefaultKeyTest(unittest.TestCase):
    def test_none_and_a_mapping_have_a_canonical_key_any_other_object_is_refused(self):
        engine = CombinedEngine([])  # any Engine: the default of the class
        key = Engine.rights_key
        self.assertEqual(key(engine, None), key(engine, {}))
        self.assertEqual(key(engine, {"country": ["Spain", "France"], "channel": "Web"}),
                         key(engine, {"channel": ["Web"], "country": ["France", "Spain"]}))
        self.assertNotEqual(key(engine, {"country": ["France"]}), key(engine, {"country": ["Spain"]}))
        for rights in (User("alice", None), "a token", ["country"]):
            with self.subTest(rights=rights), self.assertRaisesRegex(
                    TypeError, f"^your engine receives rights of type {type(rights).__name__}: define rights_key\\(rights\\) to give their cache key$"):
                key(engine, rights)


@unittest.skipIf(duckdb is None, "duckdb is not installed")
class UserObjectTest(unittest.TestCase):
    def setUp(self):
        self.engine = UserEngine()

    def test_answer_hands_the_user_to_the_engine(self):
        alice = User("alice", ["France"])
        answers = self.engine.answer({"a": SEMANTIC}, rights=alice)["answers"]
        self.assertEqual({row["country"] for row in answers["a"]["rows"]}, {"France"})
        self.assertIs(self.engine.received[-1], alice)
        # None means nothing to the library: this engine refuses it
        self.assertEqual(self.engine.answer({"a": SEMANTIC}, rights=None)["answers"]["a"]["error"], "Sign in to read the data")
        # Engine.answer needs no key: an engine without one still answers
        self.assertIn("rows", KeylessEngine().answer({"a": SEMANTIC}, rights=alice)["answers"]["a"])

    @unittest.skipUnless(has_renderer() or os.environ.get("CI"), "no renderer: node and the repository, or a wheel that carries one")
    def test_artifact_render_hands_the_user_to_the_engine(self):
        html = (ROOT / "tests" / "fixtures" / "outputs" / "weekly.html").read_text(encoding="utf-8")
        plan = Artifact(html=html).plan(outputs="teams", today="2026-12-01")
        alice = User("alice", ["France"])
        answers = plan.answers(self.engine, rights=alice)
        self.assertTrue(self.engine.received and all(rights is alice for rights in self.engine.received))
        self.assertFalse(answers.get("errors"), answers)
        self.engine.received.clear()
        result = Artifact(html=html).render(self.engine, outputs="teams", rights=alice, today="2026-12-01", now="2026-12-01T07:00:00Z")
        self.assertTrue(result.ok, result.messages)
        self.assertTrue(self.engine.received and all(rights is alice for rights in self.engine.received))

    def test_streamlit_keys_the_answers_it_keeps_with_rights_key(self):
        import bi_components.streamlit as module

        class Rerun(Exception):
            pass

        batch = {"seq": 1, "queries": {"r1": SEMANTIC}}
        st = types.SimpleNamespace(session_state={}, rerun=lambda: (_ for _ in ()).throw(Rerun()))
        component = lambda **_: types.SimpleNamespace(pending_queries=batch, events=None)  # noqa: E731
        html = '<bar-chart measure="revenue" by="country"></bar-chart>'
        with mock.patch.dict(sys.modules, {"streamlit": st}), mock.patch.object(module, "_component", return_value=component):
            with self.assertRaises(Rerun):
                module.dashboard(html, engine=self.engine, rights=User("alice", ["France"]), key="k")
            kept = st.session_state["bi_components.dashboard.k"]
            self.assertIn(self.engine.rights_key(User("alice", ["France"])), kept["given"])
            self.assertNotIn("secret-token", kept["given"])
            # Bob prints as Alice does: his key differs, so Alice's answers are dropped and his computed again
            with self.assertRaises(Rerun):
                module.dashboard(html, engine=self.engine, rights=User("bob", ["Spain"]), key="k")
            self.assertEqual({row["country"] for row in kept["answers"]["r1"]["answer"]["rows"]}, {"Spain"})
            # Without a key for a user object: refused at once, before any query
            asked = len(self.engine.received)
            with self.assertRaisesRegex(TypeError, "your engine receives rights of type User: define rights_key"):
                module.dashboard(html, engine=KeylessEngine(), rights=User("alice", None), key="other")
        self.assertEqual(len(self.engine.received), asked)

    def test_the_wrapping_engines_give_the_key_of_those_they_wrap(self):
        alice = User("alice", ["France"])

        class Keyed:
            def __init__(self, key):
                self.key = key

            def rights_key(self, rights):
                return self.key

        self.assertEqual(CombinedEngine([self.engine, self.engine]).rights_key(alice), self.engine.rights_key(alice))
        self.assertEqual(CombinedEngine([Keyed("a"), Keyed("a")]).rights_key(alice), "a")
        self.assertEqual(CombinedEngine([Keyed("a"), Keyed("b")]).rights_key(alice), '["a","b"]')
        with self.assertRaisesRegex(TypeError, "rights of type User"):
            CombinedEngine([self.engine, KeylessEngine()]).rights_key(alice)
        # The engines of the package: the default key, as before
        self.assertEqual(MeasuresEngine.combine(self.engine.inner, self.engine.inner).rights_key({"country": ["France"]}),
                         self.engine.inner.rights_key({"country": ["France"]}))


@unittest.skipIf(duckdb is None or sqlglot is None, "duckdb and sqlglot are not installed")
class ViewsEngineTest(unittest.TestCase):
    def test_your_engine_gets_the_rights_as_they_came_the_views_need_columns(self):
        from bi_components.views import ViewRegistry

        inner = UserEngine()
        connection = inner.inner.connection
        registry = ViewRegistry.for_duckdb(connection, {"orders": ["date", "country", "revenue"]}, secret=SECRET)
        engine = registry.engine(inner, connection)
        alice = User("alice", ["France"])
        self.assertEqual(engine.rights_key(alice), inner.rights_key(alice))
        # A query of named measures: to your engine, with the user
        answer = engine.query(SEMANTIC, rights=alice)
        self.assertEqual({row["country"] for row in answer["rows"]}, {"France"})
        self.assertIs(inner.received[-1], alice)
        # A view filters the tables it reads by column: a user object is refused there, with what to give
        view = {"contract": 2, "mode": "table", "table": "v", "measures": ["sum(revenue)"], "view": {"sql": "select country, revenue from orders"}}
        with self.assertRaisesRegex(TypeError, r"^the views of a dashboard filter the tables they read by column: their rights are \{column: allowed values\}, or None for every row, not User"):
            engine.query(view, rights=alice)
        with self.assertRaisesRegex(TypeError, "not User"):
            engine.select("select country from orders", rights=alice)
        self.assertEqual({row["country"] for row in engine.query(view | {"dimensions": ["country"]}, rights={"country": ["Spain"]})["rows"]}, {"Spain"})


@unittest.skipIf(duckdb is None or Client is None, "fastmcp and duckdb are not installed")
class McpTest(unittest.TestCase):
    def setUp(self):
        self.engine = UserEngine()
        self.caller = {"rights": User("alice", ["France"])}
        self.results = MemoryResultStore()

    def server(self, engine=None):
        return create_mcp_server(engine or self.engine, caller=lambda request: Caller(rights=self.caller["rights"]), results=self.results, result_secret=SECRET)

    def query(self, mcp):
        result = call(mcp, "query_data", {"measures": ["revenue"], "by": ["country"]})
        self.assertFalse(result.is_error, result.content[0].text)
        return json.loads(result.content[0].text.split("\n")[0])

    def test_result_ids_and_the_store_follow_the_key_of_the_rights(self):
        mcp = self.server()
        alice = self.query(mcp)
        self.assertEqual({row["country"] for row in alice["rows"]}, {"France"})
        self.assertTrue(all(isinstance(rights, User) for rights in self.engine.received))
        # Another object equal to Alice: the same key, the same name
        self.caller["rights"] = User("alice", ["France"], token="another token of hers")
        self.assertEqual(self.query(mcp)["id"], alice["id"])
        # Bob, who prints as Alice does: another key, another name, and Alice's result is not his
        self.caller["rights"] = User("bob", ["Spain"])
        bob = self.query(mcp)
        self.assertNotEqual(bob["id"], alice["id"])
        self.assertEqual({row["country"] for row in bob["rows"]}, {"Spain"})
        stolen = call(mcp, "show_dashboard", {"html": f'<data-table table="{alice["id"]}" by="country" measure="revenue"></data-table>'})
        self.assertTrue(stolen.is_error, stolen.content[0].text)
        self.assertNotIn("France", json.dumps(stolen.structured_content or {}))
        # The store holds keys, not users: get with the key, never with the object
        self.assertIsNotNone(self.results.get(bob["id"], rights_key=self.engine.rights_key(User("bob", ["Spain"]))))
        self.assertIsNone(self.results.get(alice["id"], rights_key=self.engine.rights_key(User("bob", ["Spain"]))))
        shown = call(mcp, "show_dashboard", {"html": f'<data-table table="{bob["id"]}" by="country" measure="revenue"></data-table>'})
        self.assertFalse(shown.is_error, shown.content[0].text)
        # run_queries hands the user to the engine too
        answered = call(mcp, "run_queries", {"queries": {"a": SEMANTIC}})
        self.assertEqual({row["country"] for row in answered.structured_content["answers"]["a"]["rows"]}, {"Spain"})

    def test_without_rights_key_each_tool_that_reads_fails_before_any_query(self):
        engine = KeylessEngine()
        mcp = self.server(engine)
        for name, arguments in (("query_data", {"measures": ["revenue"]}),
                                ("show_dashboard", {"html": '<data-table table="q_00000000" by="country" measure="revenue"></data-table>'}),
                                ("run_queries", {"queries": {"a": SEMANTIC}})):
            with self.subTest(name):
                failed = call(mcp, name, arguments)
                self.assertTrue(failed.is_error)
                self.assertIn("your engine receives rights of type User: define rights_key(rights) to give their cache key", failed.content[0].text)
        self.assertEqual(engine.received, [])


if __name__ == "__main__":
    unittest.main()
