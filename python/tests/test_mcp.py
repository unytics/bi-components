"""bi_components.mcp: the MCP server of dashboards, through the in-memory client of FastMCP, on the engine of the
package (a file of measures on DuckDB): its options (tools, limits, stores, rights, a save of one's own, tools of an
application). The server of the example, wired with it: docs/examples/server/tests/test_mcp.py.

    python3 -m unittest discover python/tests      # skipped without fastmcp and duckdb: pip install "bi-components[mcp]"
"""

from __future__ import annotations

import asyncio
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact, Caller, FileSystemArtifactStore, Limits, MemoryArtifactStore, MemoryResultStore, MeasuresEngine  # noqa: E402
from bi_components.errors import Forbidden  # noqa: E402
from bi_components._mcp_app import _library_version as library_version  # noqa: E402

try:
    import duckdb
    from fastmcp import Client

    from bi_components.mcp import SKILL_TOOLS, TOOLS, HostTool, ToolLimits, create_mcp_server, _result_id as result_id
    from bi_components.chat import create_chat_server
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None

DATA = ROOT / "docs" / "examples" / "data"
# The tools of a server without tools=
DATA_TOOLS = ["describe_data", "bi_components_reference", "query_data", "show_dashboard"]
CDN_HOST = f"https://cdn.jsdelivr.net/npm/bi-components@{library_version()}/dist/bi-components-host.js"
ARTIFACT = ('<script src="https://cdn.jsdelivr.net/npm/bi-components@1.41.0/dist/bi-components.js" defer></script>\n'
            '<value-filter dimension="country"></value-filter>\n<bar-chart measure="revenue" by="country"></bar-chart>')


class Recording(MeasuresEngine):
    """The engine of the package, with the rights it was given recorded."""

    def __init__(self):
        connection = duckdb.connect(":memory:")
        connection.execute("create table orders as select * from read_csv(?)", [str(DATA / "orders.csv")])
        engine = MeasuresEngine({**json.loads((DATA / "measures.json").read_text()), "table": "orders"}, connection)
        super().__init__(engine.measures, connection)
        self.rights = []

    def query(self, spec, *, rights, options=None):
        self.rights.append(rights)
        return super().query(spec, rights=rights, options=options)


SECRET = "a key of thirty-two characters, at least"


def calling(rights, **fields):
    """caller(request) of a server: a Caller whose rights `rights()` gives, read at each call."""
    return lambda request: Caller(rights=rights(), **fields)


def run(mcp, steps):
    async def main():
        async with Client(mcp) as client:
            return await steps(client)
    return asyncio.run(main())


def call(mcp, name, arguments):
    return run(mcp, lambda client: client.call_tool_mcp(name, arguments))


@unittest.skipIf(duckdb is None, "fastmcp and duckdb are not installed")
class ServerTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.engine = Recording()
        self.artifacts = FileSystemArtifactStore(self.folder.name)

    def server(self, **options):
        options.setdefault("artifact_url", lambda saved: f"https://example.com/artifacts/{saved.id}")
        options.setdefault("caller", lambda request: Caller(rights=None, artifacts=self.artifacts))
        return create_mcp_server(self.engine, **options)

    def query(self, mcp, **arguments):
        result = call(mcp, "query_data", arguments)
        self.assertFalse(result.is_error, result.content[0].text)
        return json.loads(result.content[0].text.split("\n")[0])

    def test_the_tools_their_audience_and_the_resource(self):
        mcp = self.server()
        tools = {tool.name: tool.model_dump(by_alias=True, exclude_none=True) for tool in run(mcp, lambda client: client.list_tools())}
        self.assertEqual(list(tools), [*DATA_TOOLS, "run_queries", "save_artifact"])
        # What tools= may name: run_queries and save_artifact are decided by the entry point
        self.assertEqual(TOOLS, (*DATA_TOOLS, *SKILL_TOOLS))
        self.assertEqual(tools["show_dashboard"]["_meta"]["ui"], {"resourceUri": "ui://bi-components/dashboard.html", "visibility": ["model", "app"]})
        self.assertFalse(tools["save_artifact"]["annotations"]["readOnlyHint"])
        self.assertEqual(mcp.name, "bi-components-dashboards")
        # The interface loads the library of this version from jsDelivr, unless the server serves it (script=)
        resource = run(mcp, lambda client: client.read_resource("ui://bi-components/dashboard.html"))[0]
        self.assertIn(json.dumps(CDN_HOST), resource.text)
        self.assertEqual(resource.meta["ui"]["csp"], {"resourceDomains": ["https://cdn.jsdelivr.net"]})

    def test_tools_left_out_and_tools_of_the_application(self):
        mcp = create_mcp_server(self.engine, caller=calling(lambda: None), tools=["bi_components_reference"], name="sales", instructions="Sales.")

        @mcp.tool
        def search_sources(text: str = "") -> str:
            """A tool of the application."""
            return f"found {text}"

        names = [tool.name for tool in run(mcp, lambda client: client.list_tools())]
        self.assertEqual(names, ["bi_components_reference", "run_queries", "search_sources"])
        self.assertEqual(run(mcp, lambda client: client.list_resources()), [])
        self.assertEqual(call(mcp, "search_sources", {"text": "co2"}).content[0].text, "found co2")
        # Without save_artifact, the reference does not tell the model of it
        self.assertNotIn("save_artifact", call(mcp, "bi_components_reference", {}).content[0].text)
        # By default, the tools that read data, then run_queries, always; save_artifact with artifact_url
        self.assertEqual([tool.name for tool in run(create_mcp_server(self.engine, caller=calling(lambda: None)), lambda client: client.list_tools())],
                         [*DATA_TOOLS, "run_queries"])
        # tools=[]: none of the library's tools of data (a host with its own), run_queries all the same
        self.assertEqual([tool.name for tool in run(create_mcp_server(self.engine, caller=calling(lambda: None), tools=[]), lambda client: client.list_tools())],
                         ["run_queries"])
        self.assertEqual([tool.name for tool in run(self.server(tools=[]), lambda client: client.list_tools())], ["run_queries", "save_artifact"])
        with self.assertRaisesRegex(ValueError, "Unknown tool: query. The tools of the library are describe_data, "):
            create_mcp_server(self.engine, caller=calling(lambda: None), tools=["query"])
        with self.assertRaises(TypeError):
            create_mcp_server(self.engine)  # the caller is required: Caller(rights=None) reads every row
        with self.assertRaisesRegex(TypeError, "caller"):
            create_mcp_server(self.engine, caller=None)
        # A caller function that gives something else than a Caller: refused at the call, never read as rights
        wrong = create_mcp_server(self.engine, caller=lambda request: None)
        self.assertTrue(call(wrong, "query_data", {"measures": ["revenue"]}).is_error)

    def test_tools_of_the_host_get_the_caller(self):
        seen = []

        def lookup(arguments, *, caller):
            seen.append((arguments, caller.user, caller.rights))
            if arguments.get("code") == "secret":
                raise Forbidden("This code is not yours to read")
            if arguments.get("code") == "crash":
                raise RuntimeError("connection to postgres://admin:secret@db failed")
            return {"code": arguments.get("code"), "label": "Shops"} if arguments.get("code") else "Give a code."

        tool = HostTool(name="lookup_code", description="Reads the label of a code of the catalog.", read_only=True,
                        input_schema={"type": "object", "properties": {"code": {"type": "string"}}}, run=lookup)
        mcp = self.server(caller=lambda request: Caller(rights={"country": ["France"]}, user="ana"), tools=[*DATA_TOOLS, tool])
        listed = {item.name: item for item in run(mcp, lambda client: client.list_tools())}
        self.assertEqual(listed["lookup_code"].input_schema, tool.input_schema)
        self.assertTrue(listed["lookup_code"].annotations.read_only_hint)
        answer = call(mcp, "lookup_code", {"code": "s1"})
        self.assertFalse(answer.is_error)
        self.assertEqual(answer.structured_content, {"code": "s1", "label": "Shops"})
        self.assertEqual(call(mcp, "lookup_code", {}).content[0].text, "Give a code.")
        self.assertEqual(seen[0], ({"code": "s1"}, "ana", {"country": ["France"]}))
        # What the package raises is told to the model; anything else goes to the log only
        refused = call(mcp, "lookup_code", {"code": "secret"})
        self.assertTrue(refused.is_error)
        self.assertIn("This code is not yours to read", refused.content[0].text)
        with self.assertLogs("bi_components", "ERROR"):
            crashed = call(mcp, "lookup_code", {"code": "crash"})
        self.assertEqual(crashed.content[0].text, "lookup_code failed.")
        for wrong in ({"name": "query_data"}, {"name": "a b"}, {"input_schema": {"type": "string"}}, {"description": ""},
                      {"input_schema": {"type": "object", "properties": {"code": {"type": "text"}}}}, {"replaces": "query_data"}):
            with self.subTest(wrong=wrong), self.assertRaises((ValueError, TypeError)):
                options = {"name": "lookup_code", "description": "d", "input_schema": {"type": "object"}, "run": lookup, **wrong}
                self.server(tools=[*DATA_TOOLS, HostTool(**options)])

    def test_the_arguments_of_a_tool_of_the_host_are_checked_against_its_schema(self):
        ran = []
        schema = {"type": "object", "properties": {"code": {"type": "string"}, "limit": {"type": "integer", "minimum": 1},
                                                   "where": {"type": "object", "properties": {"shop": {"type": "string"}}}},
                  "required": ["code"], "additionalProperties": False}
        tool = HostTool("lookup_code", "Reads a code.", schema, lambda arguments, *, caller: ran.append(arguments) or "ok")
        mcp = self.server(tools=[*DATA_TOOLS, tool])
        for arguments, said in (({}, "lookup_code refused: arguments: 'code' is a required property"),
                                ({"code": 3}, "lookup_code refused: code: 3 is not of type 'string'"),
                                ({"code": "a", "limit": 0}, "lookup_code refused: limit: 0 is less than the minimum of 1"),
                                ({"code": "a", "where": {"shop": 2}}, "lookup_code refused: where.shop: 2 is not of type 'string'"),
                                ({"code": "a", "shop": "s1"}, "lookup_code refused: arguments: Additional properties are not allowed ('shop' was unexpected)")):
            with self.subTest(arguments=arguments):
                refused = call(mcp, "lookup_code", arguments)
                self.assertTrue(refused.is_error)
                self.assertEqual(refused.content[0].text, said)
        self.assertEqual(ran, [])   # run is never called with arguments its schema refuses
        self.assertEqual(call(mcp, "lookup_code", {"code": "a", "limit": 2}).content[0].text, "ok")
        self.assertEqual(ran, [{"code": "a", "limit": 2}])
        # The schema itself is checked when the tool is made
        with self.assertRaisesRegex(ValueError, "The input_schema of lookup_code is not a JSON Schema"):
            HostTool("lookup_code", "Reads a code.", {"type": "object", "required": "code"}, lambda arguments, *, caller: "ok")

    def test_one_list_of_tools_checked_at_creation(self):
        def names(mcp):
            return [tool.name for tool in run(mcp, lambda client: client.list_tools())]

        mine = HostTool("search_sources", "Find sources.", {"type": "object"}, lambda arguments, *, caller: "found")
        # In the order given, the tools of the host among those of the library
        mcp = create_mcp_server(self.engine, caller=calling(lambda: None), tools=["query_data", mine, "describe_data", "show_dashboard"])
        self.assertEqual(names(mcp), ["query_data", "search_sources", "describe_data", "show_dashboard", "run_queries"])
        self.assertEqual(TOOLS[0], "describe_data")
        refused = {
            "Two tools have the name query_data": ["query_data", "query_data"],
            "Two tools have the name search_sources": [mine, mine],
            "has the name of a tool of the library": [HostTool("save_skill", "Mine.", {"type": "object"}, lambda arguments, *, caller: "")],
            "The HostTool run_queries has the name of a tool of the library, which the entry point registers": [
                HostTool("run_queries", "Mine.", {"type": "object"}, lambda arguments, *, caller: "")],
            "show_dashboard needs query_data": ["show_dashboard"],
            "save_skill needs get_skill": ["save_skill"],
            "describe_data and lookup both play the role describe_data": [
                "describe_data", HostTool("lookup", "The data.", {"type": "object"}, lambda arguments, *, caller: "", replaces="describe_data")],
        }
        for message, tools in refused.items():
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                create_mcp_server(self.engine, caller=calling(lambda: None), tools=tools)
        for tools in ("query_data", [3], mine):
            with self.subTest(tools=tools), self.assertRaises(TypeError):
                create_mcp_server(self.engine, caller=calling(lambda: None), tools=tools)
        # run_queries and save_artifact are decided by the entry point: named in tools=, refused with what to write
        decided = {
            "run_queries": "run_queries is not named in tools: create_mcp_server always has it (a Claude artifact loads the figures "
                           "of a live dashboard through it). Leave it out: tools=[] is a server with run_queries only",
            "save_artifact": "save_artifact is not named in tools: create_mcp_server has it when artifact_url is given (the address "
                             "of a saved artifact). Leave it out of tools and give artifact_url(saved)",
        }
        for name, message in decided.items():
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, f"^{re.escape(message)}$"):
                self.server(tools=["describe_data", name])
        # The server of the chat app: never run_queries (its panel asks api/queries), always save_artifact
        chat = {"caller": calling(lambda: None), "artifact_url": lambda saved: f"api/artifacts/{saved.id}"}
        self.assertEqual(names(create_chat_server(self.engine, **chat)), [*DATA_TOOLS, "save_artifact"])
        self.assertEqual(names(create_chat_server(self.engine, tools=["describe_data"], **chat)), ["describe_data", "save_artifact"])
        decided = {
            "run_queries": "run_queries is not named in tools: the chat app never has it (its panel asks api/queries for the "
                           "figures of a saved dashboard). Leave it out of tools",
            "save_artifact": "save_artifact is not named in tools: the chat app always has it (a saved dashboard opens in its "
                             "panel). Leave it out of tools",
        }
        for name, message in decided.items():
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, f"^{re.escape(message)}$"):
                create_chat_server(self.engine, tools=[name], **chat)
        # create_chat_server: artifact_url is required, a function
        with self.assertRaisesRegex(TypeError, "artifact_url is a function"):
            create_chat_server(self.engine, caller=calling(lambda: None), artifact_url=None)

    def test_the_options_that_are_gone_say_what_to_write(self):
        for option, hint in (("host_tools", "put each HostTool in tools="), ("context", "instructions="), ("system", "instructions=")):
            with self.subTest(option=option), self.assertRaisesRegex(TypeError, re.escape(hint)):
                create_mcp_server(self.engine, caller=calling(lambda: None), **{option: []})
        with self.assertRaisesRegex(TypeError, "instructions is a text"):
            create_mcp_server(self.engine, caller=calling(lambda: None), instructions=None)

    def test_the_instructions_and_the_descriptions_name_only_the_tools_of_the_server(self):
        def described(mcp):
            return {tool.name: f"{tool.description} {json.dumps(tool.input_schema)}" for tool in run(mcp, lambda client: client.list_tools())}

        data = HostTool("catalog", "The measures of the catalog.", {"type": "object"}, lambda arguments, *, caller: "revenue", replaces="describe_data")
        cases = [
            [*TOOLS],
            ["bi_components_reference"],
            ["query_data"],
            ["describe_data", "query_data", "show_dashboard"],
            [data, "bi_components_reference", "query_data", "show_dashboard"],
            ["describe_data"],
            [],
        ]
        url = lambda saved: ""  # noqa: E731
        # Both entry points: create_mcp_server (with and without save_artifact) and the server of the chat app
        servers = {
            "mcp": lambda tools: create_mcp_server(self.engine, caller=calling(lambda: None), tools=tools),
            "mcp, artifact_url": lambda tools: create_mcp_server(self.engine, caller=calling(lambda: None), tools=tools, artifact_url=url),
            "chat": lambda tools: create_chat_server(self.engine, caller=calling(lambda: None), tools=tools, artifact_url=url),
        }
        every = {*TOOLS, "run_queries", "save_artifact"}
        for entry, make in servers.items():
            for tools in cases:
                mcp = make(tools)
                texts = {"instructions": mcp.instructions or "", **described(mcp)}
                if "bi_components_reference" in texts:
                    texts["the reference"] = call(mcp, "bi_components_reference", {}).content[0].text
                names = {name for name in texts if name in every}
                self.assertEqual("run_queries" in names, entry != "chat")
                self.assertEqual("save_artifact" in names, entry != "mcp")
                for absent in every - names:
                    for where, text in texts.items():
                        with self.subTest(entry=entry, tools=sorted(names), absent=absent, where=where):
                            self.assertNotIn(absent, text.replace("query_data(sql=...)", "") if absent != "query_data" else text)
                # A Claude artifact through run_queries; none in the page of the chat app
                with self.subTest(entry=entry, tools=sorted(names)):
                    if entry == "chat":
                        self.assertIn("There is no Claude artifact in this page.", mcp.instructions)
                        self.assertIn("which the page opens in its panel", texts["save_artifact"])
                    else:
                        self.assertIn("a Claude artifact", mcp.instructions)
                        self.assertNotIn("no Claude artifact", " ".join(texts.values()))
        # The tool of the data by the name of whatever plays its role, first
        mcp = create_mcp_server(self.engine, caller=calling(lambda: None), tools=cases[4], artifact_url=url)
        self.assertTrue(mcp.instructions.startswith("Call catalog first, before any query_data or live dashboard"), mcp.instructions)
        self.assertIn("Use the names catalog gives.", described(mcp)["query_data"])
        self.assertIn("The names of the data come from catalog.", described(mcp)["bi_components_reference"])
        # The reference only before writing a visual or a dashboard; the host's instructions after those of the tools
        full = create_mcp_server(self.engine, caller=calling(lambda: None), instructions="The orders of the shop.")
        self.assertIn("Call bi_components_reference only before writing a visual (show_dashboard) or a live dashboard", full.instructions)
        self.assertTrue(full.instructions.endswith("\n\nThe orders of the shop."), full.instructions)
        self.assertIn("A live dashboard, of named measures, only when asked: a Claude artifact.", full.instructions)
        # Without show_dashboard, a live dashboard is the only way to draw: never "only when asked"
        live = create_mcp_server(self.engine, caller=calling(lambda: None), tools=[], instructions="Draw when it helps.")
        self.assertEqual(live.instructions, "A live dashboard: a Claude artifact.\n\nDraw when it helps.")
        # In the chat app, saved with save_artifact and opened in the panel
        chat = create_chat_server(self.engine, caller=calling(lambda: None), artifact_url=url, instructions="The orders of the shop.")
        self.assertIn("There is no Claude artifact in this page. A live dashboard (named measures, filters), only when asked for a "
                      "dashboard to filter, explore or keep: write it and save it with save_artifact, which the page opens in its "
                      "panel; to change it, save_artifact again with its id (artifact): a new version.", chat.instructions)
        alone = create_chat_server(self.engine, caller=calling(lambda: None), artifact_url=url, tools=[])
        self.assertEqual(alone.instructions, "There is no Claude artifact in this page. A live dashboard: write it and save it with "
                         "save_artifact, which the page opens in its panel; to change it, save_artifact again with its id (artifact): a new version.")

    def test_describe_data_gives_the_dictionary_and_the_reference_the_tags(self):
        mcp = self.server()
        data = call(mcp, "describe_data", {})
        self.assertFalse(data.is_error)
        text = data.content[0].text
        self.assertIn("## Measures and dimensions", text)
        self.assertIn("- revenue: Revenue, eur.", text)
        self.assertIn('Comparisons, in query_data and a live dashboard: compare="year"', text)
        reference = call(mcp, "bi_components_reference", {}).content[0].text
        self.assertIn("<bar-chart", reference)
        self.assertNotIn("## Measures and dimensions", reference)
        self.assertNotIn("- revenue: Revenue", reference)
        tool = next(tool for tool in run(mcp, lambda client: client.list_tools()) if tool.name == "describe_data")
        self.assertTrue(tool.annotations.read_only_hint)
        self.assertNotIn("ui", tool.model_dump(by_alias=True, exclude_none=True).get("_meta", {}))   # visible to the model, for every client

    def test_run_queries_names_no_tool_the_server_does_not_have(self):
        def described(mcp):
            return {tool.name: tool.description for tool in run(mcp, lambda client: client.list_tools())}

        # With query_data on the same server), run_queries sends the model there
        self.assertIn("to read figures, call query_data", described(self.server())["run_queries"])
        # Without it (a host with its own tool to read figures), no tool is named: only what run_queries is not for
        alone = create_mcp_server(self.engine, caller=calling(lambda: None), tools=["bi_components_reference"])
        description = described(alone)["run_queries"]
        self.assertNotIn("query_data", description)
        self.assertIn("not by the model: do not call it to read figures.", description)
        for name in set(TOOLS) - {"run_queries"}:
            self.assertNotIn(name, description)

    def test_the_reference_names_only_the_tools_of_the_server(self):
        def described(mcp):
            return {tool.name: tool.description for tool in run(mcp, lambda client: client.list_tools())}

        full = described(self.server())["bi_components_reference"]
        self.assertTrue(full.startswith("Read this only before writing a visual (show_dashboard) or a live dashboard (an artifact), once: "), full)
        self.assertIn("The names of the data come from describe_data.", full)
        alone = described(create_mcp_server(self.engine, caller=calling(lambda: None), tools=["bi_components_reference"]))["bi_components_reference"]
        self.assertTrue(alone.startswith("Read this only before writing a live dashboard (an artifact), once: "), alone)
        for name in set(TOOLS) - {"bi_components_reference"}:
            self.assertNotIn(name, alone)
        # In the chat app too, a live dashboard is an artifact: saved, then opened in the panel
        chat = create_chat_server(self.engine, caller=calling(lambda: None), artifact_url=lambda saved: "", tools=["bi_components_reference", "query_data", "show_dashboard"])
        shown = described(chat)["bi_components_reference"]
        self.assertTrue(shown.startswith("Read this only before writing a visual (show_dashboard) or a live dashboard (an artifact), once: "), shown)
        reference = call(chat, "bi_components_reference", {}).content[0].text
        self.assertIn("There is no Claude artifact in this page.", reference)
        self.assertIn("Write it and save it with save_artifact: the page opens it in its panel, next to the conversation.", reference)
        self.assertNotIn("Declare the capability", reference)

    def test_every_tool_reads_with_the_rights_of_the_caller_at_each_call(self):
        caller = {"rights": {"country": ["France"]}}
        mcp = self.server(caller=calling(lambda: caller["rights"]))
        extract = self.query(mcp, measures=["revenue"], by=["country"])
        self.assertEqual([row["country"] for row in extract["rows"]], ["France"])
        caller["rights"] = {"country": ["Spain"]}
        answers = call(mcp, "run_queries", {"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}}).structured_content["answers"]
        self.assertEqual([row["country"] for row in answers["a"]["rows"]], ["Spain"])
        self.assertEqual(self.engine.rights[-1], {"country": ["Spain"]})

    def test_the_time_of_a_result_comes_from_the_clock_given(self):
        results = MemoryResultStore()
        mcp = self.server(results=results, clock=lambda: "2026-01-02T03:04:05Z")
        extract = self.query(mcp, measures=["revenue"], by=["country"])
        self.assertEqual(results.get(extract["id"], rights_key=self.engine.rights_key(None))["meta"]["computed_at"], "2026-01-02T03:04:05Z")

    def test_the_results_of_query_data_in_the_store_given_and_computed_again_when_forgotten(self):
        results = MemoryResultStore()
        mcp = self.server(results=results, result_secret=SECRET)
        extract = self.query(mcp, measures=["revenue", "orders"], by=["country"], sort="revenue desc")
        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue", "orders"], "dimensions": ["country"], "sort_by": "revenue", "sort_ascending": False}
        # The name of a result signs its query and the rights of the caller with the key of the server
        self.assertEqual(extract["id"], result_id(spec, self.engine.rights_key(None), SECRET.encode()))
        self.assertNotEqual(extract["id"], result_id(spec, self.engine.rights_key({"country": ["France"]}), SECRET.encode()))
        self.assertNotEqual(extract["id"], result_id(spec, self.engine.rights_key(None), b"another key of thirty-two bytes!"))
        self.assertEqual(results.spec(extract["id"]), spec)
        self.assertEqual(extract["totals"]["orders"], sum(row["orders"] for row in results.get(extract["id"], rights_key=self.engine.rights_key(None))["rows"]))
        kept = results.forget(extract["id"])
        shown = call(mcp, "show_dashboard", {"html": f'<bar-chart table="{extract["id"]}" by="country" measure="revenue"></bar-chart>'})
        self.assertFalse(shown.is_error, shown.content[0].text)
        self.assertEqual(results.get(extract["id"], rights_key=self.engine.rights_key(None))["rows"], kept["rows"])
        with self.assertRaisesRegex(ValueError, "32 characters"):
            self.server(result_secret="short")
        self.assertEqual(shown.structured_content["version"], library_version())
        # An engine with no select answers named measures only
        refused = call(mcp, "query_data", {"sql": "select 1"})
        self.assertTrue(refused.is_error)
        self.assertIn("named measures only", refused.content[0].text)

    def test_the_result_of_one_viewer_is_never_shown_to_another(self):
        # The exploit of the review: an admin queries every country; Bob, restricted to France, cites the id of the
        # admin's result (seen in a shared conversation, or computed from the query) in show_dashboard. 1.17.0 named a
        # result by the hash of its query alone and gave it to whoever cited it.
        caller = {"rights": None}
        results = MemoryResultStore()
        mcp = self.server(caller=calling(lambda: caller["rights"]), results=results, result_secret=SECRET)
        admin = self.query(mcp, measures=["revenue"], by=["country"])
        self.assertGreater(len({row["country"] for row in results.get(admin["id"], rights_key=self.engine.rights_key(None))["rows"]}), 1)
        caller["rights"] = {"country": ["France"]}
        page = f'<data-table table="{admin["id"]}" by="country" measure="revenue"></data-table>'
        for forgotten in (False, True):
            if forgotten:  # computed again: only for the caller whose name it is
                results.forget(admin["id"])
            stolen = call(mcp, "show_dashboard", {"html": page})
            self.assertTrue(stolen.is_error, stolen.content[0].text)
            self.assertNotIn("Spain", json.dumps(stolen.structured_content or {}))
            self.assertIn(admin["id"], stolen.content[0].text)
        # Bob's own query has its own name, with his rows only; the admin's result stays the admin's
        bob = self.query(mcp, measures=["revenue"], by=["country"])
        self.assertNotEqual(bob["id"], admin["id"])
        self.assertEqual({row["country"] for row in results.get(bob["id"], rights_key=self.engine.rights_key(caller["rights"]))["rows"]}, {"France"})
        shown = call(mcp, "show_dashboard", {"html": f'<data-table table="{bob["id"]}" by="country" measure="revenue"></data-table>'})
        self.assertFalse(shown.is_error, shown.content[0].text)
        self.assertIsNone(results.get(admin["id"], rights_key=self.engine.rights_key(caller["rights"])))

    def test_rights_that_name_nothing_refuse_the_query(self):
        # Fail closed: a rights key that is no dimension (a typo, a renamed column) refuses, it never reads every row
        mcp = self.server(caller=calling(lambda: {"contry": ["France"]}))
        refused = call(mcp, "query_data", {"measures": ["revenue"], "by": ["country"]})
        self.assertTrue(refused.is_error)
        self.assertIn("Access denied", refused.content[0].text)
        answers = call(mcp, "run_queries", {"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["revenue"]}}}).structured_content["answers"]
        self.assertIn("Access denied", answers["a"]["error"])
        # {} restricts nothing, as None
        everything = self.server(caller=calling(lambda: {}))
        self.assertGreater(len(self.query(everything, measures=["revenue"], by=["country"])["rows"]), 1)

    def test_an_error_of_the_engine_is_not_told_to_the_model(self):
        class Broken(Recording):
            def query(self, spec, *, rights, options=None):
                raise RuntimeError("connection to postgres://admin:secret@db failed")

        self.engine = Broken()
        mcp = self.server()
        with self.assertLogs("bi_components", "ERROR") as logged:
            failed = call(mcp, "query_data", {"measures": ["revenue"]})
        self.assertTrue(failed.is_error)
        self.assertNotIn("secret", failed.content[0].text)
        self.assertIn("secret", "\n".join(logged.output))

    def test_the_limits(self):
        self.assertEqual(ToolLimits(), ToolLimits(**{**vars(Limits()), "max_html": 200_000, "max_shown": 120_000, "max_state_bytes": 100_000, "extract_rows": 20}))
        mcp = self.server(limits=ToolLimits(max_rows=4, extract_rows=2, max_shown=500, max_html=100, max_queries=2))
        refused = call(mcp, "query_data", {"measures": ["revenue"], "by": ["country"]})
        self.assertTrue(refused.is_error)
        self.assertIn("more than 4 rows", refused.content[0].text)
        extract = self.query(mcp, measures=["revenue"], by=["channel"])
        self.assertEqual(len(extract["rows"]), 2)
        shown = call(mcp, "show_dashboard", {"html": f'<data-table table="{extract["id"]}" by="channel" measure="revenue"></data-table>'})
        self.assertTrue(shown.is_error)
        self.assertIn("more than 500, which a client does not show", shown.content[0].text)
        self.assertIn("at most 100 characters", call(mcp, "save_artifact", {"title": "A", "html": ARTIFACT}).content[0].text)
        batch = call(mcp, "run_queries", {"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}})
        self.assertIn("more than 4 rows", batch.structured_content["answers"]["a"]["error"])
        too_many = call(mcp, "run_queries", {"queries": {str(index): {"contract": 2, "mode": "semantic", "measures": ["revenue"]} for index in range(3)}})
        self.assertTrue(too_many.is_error)
        self.assertIn("at most 2 queries", too_many.content[0].text)
        # The Limits of answer_queries are enough
        small = self.server(limits=Limits(max_bytes=100))
        answer = call(small, "run_queries", {"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}}).structured_content["answers"]["a"]
        self.assertIn("more than 0 KB", answer["error"])

    def test_save_artifact_in_an_artifact_store_with_its_author(self):
        mcp = self.server(caller=lambda request: Caller(rights=None, user="ada@example.com", artifacts=self.artifacts))
        saved = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT})
        self.assertFalse(saved.is_error, saved.content[0].text)
        content = saved.structured_content
        self.assertEqual(content, {"id": content["id"], "version": 1, "url": f"https://example.com/artifacts/{content['id']}"})
        self.assertEqual(saved.content[0].text, f'Artifact "Countries" saved, version 1: {content["url"]}')
        saved_one = self.artifacts.get(content["id"])
        self.assertEqual((saved_one.author, saved_one.owner), ("ada@example.com", "ada@example.com"))
        again = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": content["id"], "expected_version": 1}).structured_content
        self.assertEqual(again["version"], 2)
        # Without the version it was written from: refused. Written from an older one than the latest: refused, with
        # the HTML to write the change on
        blind = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": content["id"]})
        self.assertIn("expected_version is missing", blind.content[0].text)
        self.artifacts.save(Artifact(html="<p>Bob's</p>", title="Countries", id=content["id"], author="bob@example.com"))
        late = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": content["id"], "expected_version": 2})
        self.assertTrue(late.is_error)
        self.assertRegex(late.content[0].text, r"Version 3 was saved by bob@example.com at .*, after version 2\. .* expected_version=3:\n<p>Bob's</p>")
        self.assertEqual(len(self.artifacts.versions(content["id"])), 3)
        unknown = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": "f00d"})
        self.assertTrue(unknown.is_error)
        self.assertIn("leave artifact out", unknown.content[0].text)
        not_an_id = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": "../outside"})
        self.assertIn("An id is", not_an_id.content[0].text)
        # A caller without a store: refused, with a message
        nowhere = self.server(caller=lambda request: Caller(rights=None))
        self.assertIn("No artifact is kept here", call(nowhere, "save_artifact", {"title": "Countries", "html": ARTIFACT}).content[0].text)

    def test_save_artifact_in_a_store_of_the_host_that_refuses(self):
        class Reviewed(MemoryArtifactStore):
            """The store of the host: what a person may write is its primitives' decision."""

            locked: set = set()

            def write_version(self, artifact, *, replace=False):
                if artifact.id in self.locked:
                    raise Forbidden("This artifact is certified: it is read-only.")
                if "Draft" in artifact.title:
                    raise ValueError("A draft is not proposed: give the final title.")
                return super().write_version(artifact, replace=replace)

        store = Reviewed()
        store.save(Artifact(html=ARTIFACT, title="Certified", id="certified"))
        store.locked = {"certified"}   # read-only for this caller
        mcp = self.server(caller=lambda request: Caller(rights=None, user="bob", artifacts=store))
        refused = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT, "artifact": "certified", "expected_version": 1})
        self.assertTrue(refused.is_error)
        self.assertEqual(refused.content[0].text, "The artifact was not saved: This artifact is certified: it is read-only. "
                                                  "Leave artifact out to save a copy of it of your own.")
        draft = call(mcp, "save_artifact", {"title": "Draft", "html": ARTIFACT})
        self.assertEqual(draft.content[0].text, "The artifact was not saved: A draft is not proposed: give the final title.")
        copy = call(mcp, "save_artifact", {"title": "Countries", "html": ARTIFACT})
        self.assertFalse(copy.is_error)
        self.assertEqual(store.get(copy.structured_content["id"]).owner, "bob")
        # The checks of the dashboard come first
        wrong = call(mcp, "save_artifact", {"title": "Countries", "html": '<bar-chart measure="profit" by="country"></bar-chart>'})
        self.assertIn("was not saved. Fix these errors", wrong.content[0].text)


class LikeForLike(Recording):
    """An engine with a comparison rule of its own (like-for-like days, a constant scope): the variation it writes is
    not the gap between the value and the previous one. It declares a comparison of its own next to yoy."""

    VARIATION = -0.009

    def __init__(self, variation=True, note=None):
        super().__init__()
        self.writes_variation = variation
        self.note = note  # what it says of its comparison, on its columns of role previous and variation

    def capabilities(self):
        found = super().capabilities()
        return {**found, "comparisons": [*found["comparisons"], {"name": "like_for_like", "label": "Like for like", "description": "Same weekdays, stores open both years"}]}

    def query(self, spec, *, rights, options=None):
        method = spec.get("period_comparison_method")
        answer = super().query({**spec, "period_comparison_method": "yoy" if method == "like_for_like" else method}, rights=rights, options=options)
        if not method:
            return answer
        columns = [column for column in answer["columns"] if self.writes_variation or column.get("role") != "variation"]
        if self.note:
            columns = [{**column, "note": self.note} if column.get("role") else column for column in columns]
        names = {column["name"] for column in columns}
        rows = [{key: (self.VARIATION if key.endswith("_variation") else value) for key, value in row.items() if key in names} for row in answer["rows"]]
        return {**answer, "columns": columns, "rows": rows}


@unittest.skipIf(duckdb is None, "fastmcp and duckdb are not installed")
class CompareTest(unittest.TestCase):
    """query_data(compare=...): the engine computes the comparison, and its previous values and variations are kept as
    it gives them, in the extract, the result, the totals and the dashboard that cites it."""

    PERIOD = ["2026-11-01", "2026-11-30"]

    def server(self, engine, **options):
        self.engine = engine
        options.setdefault("caller", lambda request: Caller(rights=None))
        return create_mcp_server(engine, **options)

    def query(self, mcp, **arguments):
        result = call(mcp, "query_data", arguments)
        self.assertFalse(result.is_error, result.content[0].text)
        return json.loads(result.content[0].text.split("\n")[0]), result.content[0].text

    def refused(self, mcp, **arguments):
        result = call(mcp, "query_data", arguments)
        self.assertTrue(result.is_error)
        return result.content[0].text

    def test_compare_year_asks_the_engine_and_keeps_the_roles_of_its_columns(self):
        results = MemoryResultStore()
        mcp = self.server(Recording(), results=results, result_secret=SECRET)
        extract, text = self.query(mcp, measures=["revenue"], by=["country"], period=self.PERIOD, compare="year")
        self.assertEqual(results.spec(extract["id"])["period_comparison_method"], "yoy")
        self.assertEqual(extract["columns"], [
            {"name": "country", "type": "text", "label": "Country"},
            {"name": "revenue", "type": "number", "label": "Revenue", "format": "eur"},
            {"name": "revenue_prev", "type": "number", "role": "previous", "of": "revenue"},
            {"name": "revenue_variation", "type": "number", "role": "variation", "of": "revenue"},
        ])
        self.assertIn("revenue_prev", extract["rows"][0])
        self.assertIn("cite it as it is", text)
        # The totals: the engine compares the whole selection
        self.assertEqual(set(extract["totals"]), {"revenue", "revenue_prev", "revenue_variation"})
        # Another query, another name; month, previous and the names of the engine as the tags take them
        plain, _ = self.query(mcp, measures=["revenue"], by=["country"], period=self.PERIOD)
        self.assertNotEqual(plain["id"], extract["id"])
        self.assertNotIn("revenue_prev", [column["name"] for column in plain["columns"]])
        for compare, method in (("month", "mom"), ("previous", "prev_period"), ("yoy", "yoy")):
            found, _ = self.query(mcp, measures=["revenue"], period=self.PERIOD, compare=compare)
            self.assertEqual(results.spec(found["id"])["period_comparison_method"], method)

    def test_a_variation_of_the_engine_is_kept_as_it_is_everywhere(self):
        results = MemoryResultStore()
        mcp = self.server(LikeForLike(), results=results)
        extract, _ = self.query(mcp, measures=["revenue"], by=["country"], period=self.PERIOD, compare="like_for_like")
        self.assertEqual(results.spec(extract["id"])["period_comparison_method"], "like_for_like")
        row = extract["rows"][0]
        self.assertNotAlmostEqual((row["revenue"] - row["revenue_prev"]) / row["revenue_prev"], LikeForLike.VARIATION)
        self.assertEqual({row["revenue_variation"] for row in extract["rows"]}, {LikeForLike.VARIATION})
        entry = results.get(extract["id"], rights_key=self.engine.rights_key(None))
        self.assertEqual({row["revenue_variation"] for row in entry["rows"]}, {LikeForLike.VARIATION})
        self.assertEqual(extract["totals"]["revenue_variation"], LikeForLike.VARIATION)
        # The dashboard that cites it holds the variation of the engine, with its role
        shown = call(mcp, "show_dashboard", {"html": f'<data-table table="{extract["id"]}" by="country" measure="revenue"></data-table>'})
        self.assertFalse(shown.is_error, shown.content[0].text)
        state = re.search(r'data-bi-state="q_[0-9a-f]{8}">(.*?)</script>', shown.structured_content["html"]).group(1)
        kept = json.loads(state)
        self.assertIn({"name": "revenue_variation", "type": "number", "role": "variation", "of": "revenue"}, kept["columns"])
        self.assertEqual({row["revenue_variation"] for row in kept["rows"]}, {LikeForLike.VARIATION})
        # A score-card of one row with compare shows it; with compare, a result asked without one is refused
        whole, _ = self.query(mcp, measures=["revenue"], period=self.PERIOD, compare="like_for_like")
        self.assertNotIn("totals", whole)
        card = call(mcp, "show_dashboard", {"html": f'<score-card table="{whole["id"]}" measure="revenue" compare></score-card>'})
        self.assertFalse(card.is_error, card.content[0].text)
        alone, _ = self.query(mcp, measures=["revenue"], period=self.PERIOD)
        wrong = call(mcp, "show_dashboard", {"html": f'<score-card table="{alone["id"]}" measure="revenue" compare></score-card>'})
        self.assertTrue(wrong.is_error)
        self.assertIn("holds no comparison of revenue. Ask query_data with compare", wrong.content[0].text)

    def test_the_note_of_the_comparison_is_kept_in_the_extract_and_the_dashboard_that_cites_it(self):
        mcp = self.server(LikeForLike(note="Comparable days, constant scope"), results=MemoryResultStore())
        extract, _ = self.query(mcp, measures=["revenue"], by=["country"], period=self.PERIOD, compare="like_for_like")
        self.assertEqual(extract["columns"][-2:], [
            {"name": "revenue_prev", "type": "number", "role": "previous", "of": "revenue", "note": "Comparable days, constant scope"},
            {"name": "revenue_variation", "type": "number", "role": "variation", "of": "revenue", "note": "Comparable days, constant scope"},
        ])
        self.assertNotIn("note", extract["columns"][1])
        # The frozen state of the dashboard keeps it: its visuals show it on hover
        shown = call(mcp, "show_dashboard", {"html": f'<data-table table="{extract["id"]}" by="country" measure="revenue"></data-table>'})
        self.assertFalse(shown.is_error, shown.content[0].text)
        state = re.search(r'data-bi-state="q_[0-9a-f]{8}">(.*?)</script>', shown.structured_content["html"]).group(1)
        self.assertIn({"name": "revenue_variation", "type": "number", "role": "variation", "of": "revenue", "note": "Comparable days, constant scope"},
                      json.loads(state)["columns"])

    def test_totals_without_a_variation_of_the_engine_hold_the_previous_value_only(self):
        mcp = self.server(LikeForLike(variation=False))
        extract, _ = self.query(mcp, measures=["revenue"], by=["country"], period=self.PERIOD, compare="year")
        self.assertEqual(set(extract["totals"]), {"revenue", "revenue_prev"})
        self.assertNotIn("revenue_variation", [column["name"] for column in extract["columns"]])

    def test_a_comparison_the_engine_does_not_offer_is_refused_with_the_accepted_values(self):
        mcp = self.server(LikeForLike())
        self.assertIn('compare="week" is not a comparison of this engine. Write one of: year, month, previous, like_for_like.', self.refused(mcp, measures=["revenue"], compare="week"))
        tool = next(tool for tool in run(mcp, lambda client: client.list_tools()) if tool.name == "query_data")
        self.assertIn("never compare two results of query_data yourself. compare takes: year, month, previous, like_for_like.", tool.description)
        self.assertIn("m_prev and m_variation", tool.input_schema["properties"]["compare"]["description"])
        data = call(mcp, "describe_data", {}).content[0].text
        self.assertIn('compare="like_for_like" (Like for like): Same weekdays, stores open both years', data)
        self.assertIn("Never compare two results of query_data yourself.", call(mcp, "bi_components_reference", {}).content[0].text)
        # With sql: refused
        self.assertIn("not both", self.refused(mcp, sql="select 1", compare="year"))

        class Flat(Recording):
            def capabilities(self):
                return {**super().capabilities(), "comparisons": []}

        flat = self.server(Flat())
        self.assertIn("this engine compares no period. Leave compare out.", self.refused(flat, measures=["revenue"], compare="year"))

    def test_quotes_around_sort_are_removed(self):
        from bi_components.mcp import _normalized

        for sort in ('"revenue desc"', "'revenue desc'", ' "\'revenue desc\'" '):
            spec = _normalized(Recording(), {"measures": ["revenue"], "by": ["country"], "sort": sort})
            self.assertEqual((spec["sort_by"], spec["sort_ascending"]), ("revenue", False), sort)
        self.assertEqual(_normalized(Recording(), {"measures": ["revenue"], "sort": '"revenue"'})["sort_by"], "revenue")


@unittest.skipIf(duckdb is None, "fastmcp and duckdb are not installed")
class ColumnTypeTest(unittest.TestCase):
    def test_a_day_or_a_timestamp_is_a_date_and_a_text_that_starts_like_a_day_is_a_text(self):
        from bi_components.mcp import _column_type

        for value in ["2026-03-15", "2026-03-15T13:45:30Z", "2026-03-15 13:45:30", "2026-03-15T13:45:30.123456+02:00"]:
            self.assertEqual(_column_type(value), "date", value)
        for value in ["2026-01-01 promo", "2026-1-1", "20260101", None, True]:
            self.assertEqual(_column_type(value), "text", value)
        self.assertEqual(_column_type(3.5), "number")

    def test_the_columns_of_an_entry_come_from_those_of_the_answer(self):
        """`query_data` keeps a result with the columns of the answer: `date` is a date, the measures are numbers, the
        others text (the grain of the result); their labels and formats are kept. An answer without `columns` is
        refused, never read with columns guessed from its rows."""
        from bi_components.mcp import _compute

        class Engine:
            def __init__(self, answer):
                self.answer = answer

            def query(self, spec, *, rights):
                return self.answer

        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "date_granularity": "month"}
        answer = {"contract": 2, "columns": [{"name": "date"}, {"name": "country", "label": "Country"}, {"name": "revenue", "label": "Revenue", "format": "eur"}],
                  "rows": [{"date": "2026-01-01", "country": "France", "revenue": 3.5}], "meta": {}}
        entry = _compute(Engine(answer), spec, None, ToolLimits(), clock=lambda: "2026-01-02T03:04:05Z")
        self.assertEqual(entry["columns"], [
            {"name": "date", "type": "date"},
            {"name": "country", "type": "text", "label": "Country"},
            {"name": "revenue", "type": "number", "label": "Revenue", "format": "eur"},
        ])
        self.assertEqual(entry["meta"], {"certified": True, "computed_at": "2026-01-02T03:04:05Z", "row_count": 1})
        with self.assertRaisesRegex(ValueError, "^The answer has no columns"):
            _compute(Engine({"rows": answer["rows"], "meta": {}}), spec, None, ToolLimits())


def bundle_manifest(builtins=("score-card", "data-table")) -> dict:
    """The manifest bi-components bundle writes beside a bundle: the components of docs/examples/custom-components
    (<my-target-bars>...), read by Node, and the components of the library the bundle holds."""
    found = subprocess.run(["node", str(ROOT / "bin/bi-components.mjs"), "manifest", "--components", str(ROOT / "docs/examples/custom-components/components/index.js")],
                           capture_output=True, text=True, check=True)
    return {**json.loads(found.stdout), "builtins": list(builtins)}


BUNDLE_URL = "https://bi.example.org/assets/bi-components-acme.js"
TARGETS = '<my-target-bars table="{result}" by="country" measure="revenue" targets="France:100000, *:50000"></my-target-bars>'


@unittest.skipIf(duckdb is None or not shutil.which("node"), "fastmcp, duckdb and Node are needed")
class BundleTest(unittest.TestCase):
    """create_mcp_server(..., bundle_url=..., components=<its manifest>): the interface, show_dashboard and the Claude
    artifacts draw with a bundle of your own."""

    @classmethod
    def setUpClass(cls):
        cls.manifest = bundle_manifest()

    def setUp(self):
        self.engine = Recording()
        self.artifacts = MemoryArtifactStore()

    def server(self, **options):
        return create_mcp_server(self.engine, caller=lambda request: Caller(rights=None, artifacts=self.artifacts),
                                 artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}", **options)

    def test_the_interface_loads_the_bundle_and_the_reference_writes_it(self):
        mcp = self.server(bundle_url=BUNDLE_URL, components=self.manifest)
        resource = run(mcp, lambda client: client.read_resource("ui://bi-components/dashboard.html"))[0]
        self.assertIn(f'"components": "{BUNDLE_URL}"', resource.text)
        self.assertNotIn('"version"', resource.text)   # every result is shown with the bundle
        self.assertEqual(resource.meta["ui"]["csp"], {"resourceDomains": ["https://cdn.jsdelivr.net", "https://bi.example.org"]})
        reference = call(mcp, "bi_components_reference", {}).content[0].text
        self.assertIn(f'<script src="{BUNDLE_URL}" defer></script>', reference)
        self.assertNotIn("/dist/bi-components.js", reference)
        self.assertIn("<my-target-bars", reference)
        self.assertNotIn("<bar-chart>:", reference)   # a component of the library the bundle does not hold

    def test_show_dashboard_and_save_artifact_check_with_the_components_of_the_bundle(self):
        mcp = self.server(bundle_url=BUNDLE_URL, components=self.manifest)
        result = json.loads(call(mcp, "query_data", {"measures": ["revenue"], "by": ["country"]}).content[0].text.split("\n")[0])["id"]
        shown = call(mcp, "show_dashboard", {"html": TARGETS.format(result=result)})
        self.assertFalse(shown.is_error, shown.content[0].text)
        self.assertIn("1 component,", shown.content[0].text)
        self.assertEqual(list(shown.structured_content), ["html"])   # no version: the interface shows it with the bundle
        refused = call(mcp, "show_dashboard", {"html": f'<bar-chart table="{result}" by="country" measure="revenue"></bar-chart>'})
        self.assertTrue(refused.is_error)
        self.assertIn("<bar-chart> is not available in this bundle", refused.content[0].text)
        # The artifact loads the bundle: its script line is the library's, not an address the frame refuses
        html = f'<script src="{BUNDLE_URL}" defer></script>\n<my-target-bars measure="revenue" by="country" targets="France:100000, *:50000"></my-target-bars>'
        saved = call(mcp, "save_artifact", {"title": "Targets", "html": html})
        self.assertFalse(saved.is_error, saved.content[0].text)
        # Without a bundle, the frames load bi-components.js: a component of a page is not drawn by show_dashboard
        plain = self.server()
        result = json.loads(call(plain, "query_data", {"measures": ["revenue"], "by": ["country"]}).content[0].text.split("\n")[0])["id"]
        self.assertTrue(call(plain, "show_dashboard", {"html": TARGETS.format(result=result)}).is_error)

    def test_both_or_neither(self):
        page_components = {key: value for key, value in self.manifest.items() if key != "builtins"}
        for options, message in [
            ({"bundle_url": BUNDLE_URL}, "bundle_url needs the manifest of the bundle in components="),
            ({"bundle_url": BUNDLE_URL, "components": page_components}, "bundle_url needs the manifest of the bundle"),
            ({"components": self.manifest}, "components= is the manifest of a bundle \\(it has builtins\\): give its https address in bundle_url="),
            ({"bundle_url": "http://bi.example.org/bi-components-acme.js", "components": self.manifest}, "https address"),
            ({"bundle_url": "https://bi.example.org/acme.js", "components": self.manifest}, "named bi-components-<name>.js"),
        ]:
            with self.subTest(options=list(options)), self.assertRaisesRegex(ValueError, message):
                self.server(**options)
        # The components of the pages (no builtins): as before, without bundle_url
        self.server(components=page_components)

    def test_the_server_of_a_chat_page_draws_with_the_bundle_of_the_page(self):
        chat = {"caller": lambda request: Caller(rights=None), "artifact_url": lambda saved: f"api/artifacts/{saved.id}"}
        mcp = create_chat_server(self.engine, components=self.manifest, **chat)
        result = json.loads(call(mcp, "query_data", {"measures": ["revenue"], "by": ["country"]}).content[0].text.split("\n")[0])["id"]
        shown = call(mcp, "show_dashboard", {"html": TARGETS.format(result=result)})
        self.assertFalse(shown.is_error, shown.content[0].text)
        with self.assertRaisesRegex(TypeError, "bundle_url is for the interface of create_mcp_server"):
            create_chat_server(self.engine, components=self.manifest, bundle_url=BUNDLE_URL, **chat)


class OptionalTest(unittest.TestCase):
    def test_the_package_imports_without_fastmcp_and_says_how_to_install_it(self):
        script = ("import sys; sys.modules['fastmcp'] = None\n"
                  "import bi_components\n"
                  "try:\n    import bi_components.mcp\nexcept ImportError as error:\n    print(error)\n")
        result = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, cwd=HERE.parent / "src", check=True)
        self.assertIn('pip install "bi-components[mcp]"', result.stdout)


if __name__ == "__main__":
    unittest.main()
