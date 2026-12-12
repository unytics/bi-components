"""ORIGIN_AUTH: only the proxy in front of the server (the Cloudflare Worker on unytics.io) is answered.

    python -m pytest docs/examples/server/tests/test_origin_auth.py
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
os.environ.setdefault("DEMO_TODAY", "2026-12-01")
sys.path.insert(0, str(SERVER))

from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
from origin_auth import allowed  # noqa: E402

INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}}
MCP = {"content-type": "application/json", "accept": "application/json, text/event-stream"}


def app(origin_auth: str | None, **more):
    return server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts, identity=server.identity,
                             playground=server.playground, public_url="http://test/bi-components/examples/mcp-app/mcp",
                             playground_path="bi-components/examples/playground", origin_auth=origin_auth, **more)


def test_without_origin_auth_everything_is_answered(monkeypatch):
    monkeypatch.delenv("ORIGIN_AUTH", raising=False)
    with TestClient(app(None)) as client:
        assert client.get("/bi-components/examples/playground/api/config").status_code == 200
        assert client.post("/bi-components/examples/mcp-app/mcp", json=INIT, headers=MCP).status_code == 200


def test_with_origin_auth_only_the_proxy_is_answered():
    with TestClient(app("s3cret-value")) as client:
        for headers in ({}, {"x-origin-auth": "wrong"}, {"x-origin-auth": ""}, {"cf-connecting-ip": "203.0.113.7"}):
            for method, path, body in (("GET", "/bi-components/examples/playground/", None),
                                       ("GET", "/bi-components/examples/playground/api/config", None),
                                       ("POST", "/bi-components/examples/playground/api/queries", {"queries": {}}),
                                       ("POST", "/bi-components/examples/mcp-app/mcp", INIT)):
                refused = client.request(method, path, json=body, headers={**MCP, **headers})
                assert refused.status_code == 403, (path, headers)
                assert refused.headers["cache-control"] == "no-store"
                assert "s3cret" not in refused.text
        ok = {"x-origin-auth": "s3cret-value"}
        assert client.get("/bi-components/examples/playground/api/config", headers=ok).status_code == 200
        answered = client.post("/bi-components/examples/mcp-app/mcp", json=INIT, headers={**MCP, **ok})
        assert answered.status_code == 200 and answered.json()["result"]["serverInfo"]
        assert client.get("/health").json() == {"ok": True}, "the health check stays open"


def test_allowed():
    assert allowed(None, "")  # no secret: nothing is checked
    assert allowed("x", "x") and allowed(b"x", "x")
    assert not allowed(None, "x") and not allowed("y", "x") and not allowed("x ", "x")
