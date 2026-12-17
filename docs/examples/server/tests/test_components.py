"""Each part of the server is a class given to create_app: another engine, store or identity is another instance,
with nothing else to change.

    pytest docs/examples/server
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from fastmcp import Client

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server  # noqa: E402
from identity import DemoIdentity  # noqa: E402
from bi_components import Engine, MemoryResultStore, QueryError  # noqa: E402
from stores import artifact_store  # noqa: E402


class FakeEngine(Engine):
    """An engine of your own: an `Engine` with `query(spec, *, rights, options=None)` and `capabilities()`, nothing
    more. What a viewer may read is a `QueryError`; any other exception is "Query failed" to them."""

    def __init__(self):
        self.asked = []

    def capabilities(self):
        return {"modes": ["semantic"], "measures": [{"name": "visits"}], "dimensions": [{"name": "page"}]}

    def query(self, spec, *, rights, options=None):
        self.asked.append((spec, rights))
        if spec.get("measures") != ["visits"]:
            raise QueryError("Unknown measure: only visits")
        # Its columns describe its rows, in the order to display (columns_for(spec) gives those of a query)
        columns = [{"name": "page"}, {"name": "visits", "label": "Visits"}]
        return {"columns": columns, "rows": [{"page": "home", "visits": 12}, {"page": "docs", "visits": 7}], "meta": {}}


class AuditedResults(MemoryResultStore):
    """A store of your own: the same methods (here, the memory store, counting what it keeps)."""

    def __init__(self):
        super().__init__()
        self.saved = []

    def save(self, name, spec, result, *, rights_key):
        self.saved.append(name)
        super().save(name, spec, result, rights_key=rights_key)


class SignedIn(DemoIdentity):
    """A sign-in of your own: the rights of the session (a real one reads the token or the cookie)."""

    def session_rights(self):
        return {"page": ["home"]}


def test_another_engine_store_and_identity_are_other_instances():
    engine, results = FakeEngine(), AuditedResults()
    app = server.create_app(engine=engine, results=results, artifacts=artifact_store("test-artifacts"), identity=SignedIn())

    async def calls():
        async with Client(app.state.mcp) as client:
            data = await client.call_tool_mcp("query_data", {"measures": ["visits"], "by": ["page"]})
            sql = await client.call_tool_mcp("query_data", {"sql": "select 1"})
            batch = await client.call_tool_mcp("run_queries", {"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["visits"]}, "b": {"contract": 2, "mode": "semantic", "measures": ["sales"]}}})
            return data, sql, batch

    data, sql, batch = asyncio.run(calls())
    extract = json.loads(data.content[0].text.split("\n")[0])
    assert extract["rows"] == [{"page": "home", "visits": 12}, {"page": "docs", "visits": 7}]
    assert results.saved == [extract["id"]]
    # An engine with no `select` answers named measures only
    assert sql.is_error and "named measures only" in sql.content[0].text
    answers = batch.structured_content["answers"]
    assert answers["a"]["rows"][0] == {"page": "home", "visits": 12} and answers["b"] == {"contract": 2, "error": "Unknown measure: only visits"}
    # Every query had the rights of the session
    assert {json.dumps(rights) for _, rights in engine.asked} == {'{"page": ["home"]}'}
    # The page of a saved artifact asks the same engine; without a playground, no playground page
    client = TestClient(app)
    assert client.post("/mcp/api/queries", json={"queries": {"a": {"contract": 2, "mode": "semantic", "measures": ["visits"]}}}).json()["answers"]["a"]["rows"][1]["visits"] == 7
    assert client.get("/api/config").status_code == 404
