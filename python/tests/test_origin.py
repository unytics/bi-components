"""query_origin(): where the query an engine answers comes from, set by the library around each call it serves: a tool
of the MCP server (of the package or of the host), api/queries of the chat app (and the artifact the page shows), a
render (and its artifact). Nothing outside of a call of the library.

    python3 -m unittest python/tests/test_origin.py
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact, Caller, MeasuresEngine, QueryOrigin, query_origin, query_origin_set  # noqa: E402

try:
    import duckdb
    from fastmcp import Client

    from bi_components.chat import create_chat_app
    from bi_components.mcp import HostTool, create_mcp_server
    from test_chat import call as http
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None
from test_opaque_rights import has_renderer  # noqa: E402

DATA = HERE.parents[1] / "docs" / "examples" / "data"
QUERY = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
WEEKLY = (HERE.parents[1] / "tests" / "fixtures" / "outputs" / "weekly.html").read_text(encoding="utf-8")
RENDER = {"outputs": "teams", "today": "2026-12-01", "now": "2026-12-01T07:00:00Z"}


class Measured(MeasuresEngine):
    """The engine of the package, with the origin of each query it answered, and the thread it ran in."""

    def __init__(self):
        connection = duckdb.connect(":memory:")
        connection.execute("create table orders as select * from read_csv(?)", [str(DATA / "orders.csv")])
        engine = MeasuresEngine({**json.loads((DATA / "measures.json").read_text()), "table": "orders"}, connection)
        super().__init__(engine.measures, connection)
        self.seen = []

    def query(self, spec, *, rights, options=None):
        self.seen.append((query_origin(), threading.current_thread() is threading.main_thread()))
        return super().query(spec, rights=rights, options=options)


class OriginTest(unittest.TestCase):
    def test_a_value_none_outside_of_a_call(self):
        self.assertIsNone(query_origin())
        with query_origin_set(QueryOrigin("page", artifact="a1b2", version=4)) as origin:
            self.assertEqual(query_origin(), origin)
            self.assertEqual(origin.to_dict(), {"kind": "page", "tool": None, "artifact": "a1b2", "version": 4})
        self.assertIsNone(query_origin())
        with self.assertRaises(ValueError):
            QueryOrigin("artifact")
        with self.assertRaises(TypeError):
            QueryOrigin("render", version="4")
        with self.assertRaises(TypeError):
            with query_origin_set({"kind": "tool"}):
                pass


@unittest.skipIf(duckdb is None, "fastmcp and duckdb are not installed")
class ServedTest(unittest.TestCase):
    def setUp(self):
        self.engine = Measured()

    def run_tools(self, mcp, calls):
        async def main():
            async with Client(mcp) as client:
                return [await client.call_tool_mcp(name, arguments) for name, arguments in calls]
        return asyncio.run(main())

    def test_the_tools_of_the_package_and_of_the_host(self):
        engine = self.engine

        def figures(arguments, *, caller):   # a tool of the host that asks the engine itself, then renders
            engine.query(QUERY, rights=caller.rights)
            Artifact(html=WEEKLY, id="weekly", version=3).plan(outputs="teams", today="2026-12-01").answers(engine, rights=caller.rights)
            return "done"

        mcp = create_mcp_server(engine, caller=lambda request: Caller(rights=None),
                                tools=["describe_data", "bi_components_reference", "query_data", "show_dashboard", HostTool("figures", "Figures of the host.", {"type": "object"}, figures)])
        results = self.run_tools(mcp, [("query_data", {"measures": ["revenue"], "by": ["country"]}),
                                       ("run_queries", {"queries": {"q": QUERY}}), ("figures", {})])
        self.assertFalse(any(result.is_error for result in results), results)
        origins = [origin for origin, _ in engine.seen]
        self.assertIn(QueryOrigin("tool", tool="query_data"), origins)
        self.assertIn(QueryOrigin("tool", tool="run_queries"), origins)
        self.assertIn(QueryOrigin("tool", tool="figures"), origins)
        # The outputs of a plan asked by a tool: a render, and the tool that asked
        self.assertIn(QueryOrigin("render", tool="figures"), origins)
        self.assertTrue(all(origin is not None for origin in origins))
        self.assertIsNone(query_origin())

    def test_api_queries_of_the_chat_app_and_the_artifact_of_the_page(self):
        app = create_chat_app(self.engine, None, caller=lambda request: Caller(rights=None))
        status, _, body = http(app, "POST", "/api/queries", {"queries": {"q": QUERY}, "artifact": {"id": "a1b2", "version": 4}})
        self.assertEqual(status, 200, body)
        status, _, body = http(app, "POST", "/api/queries", {"queries": {"q": QUERY}})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.engine.seen, [(QueryOrigin("page", artifact="a1b2", version=4), False), (QueryOrigin("page"), False)])
        for wrong in ("a1b2", {"id": "../x"}, {"id": "a1b2", "version": "4"}, {"version": 4}):
            status, _, body = http(app, "POST", "/api/queries", {"queries": {"q": QUERY}, "artifact": wrong})
            self.assertEqual(status, 400, wrong)
            self.assertIn('"version": its number', json.loads(body)["detail"])
        self.assertEqual(len(self.engine.seen), 2)

    @unittest.skipUnless(has_renderer() or os.environ.get("CI"), "no renderer: node and the repository, or a wheel that carries one")
    def test_a_render_of_an_artifact(self):
        self.assertTrue(Artifact(html=WEEKLY, id="monthly", version=2).render(self.engine, rights=None, **RENDER).ok)
        self.assertEqual({origin for origin, _ in self.engine.seen}, {QueryOrigin("render", artifact="monthly", version=2)})
        self.engine.seen.clear()
        Artifact(html=WEEKLY).render(self.engine, rights=None, **RENDER)
        self.assertEqual({origin for origin, _ in self.engine.seen}, {QueryOrigin("render")})


if __name__ == "__main__":
    unittest.main()
