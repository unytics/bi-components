"""Only the proxy in front of the server may call it (ORIGIN_AUTH): optional, off by default.

On unytics.io the Cloudflare Worker bi-components-router (.github/workflows/cloudflare/worker.js) forwards the paths of
the examples to their Cloud Run service, which also answers at its own address (*.run.app). The Worker adds its secret
ORIGIN_AUTH to every request in the header X-Origin-Auth; Cloud Run gives the same secret to the server as ORIGIN_AUTH
(Secret Manager, bi-components-runtime-origin-auth, managed by unytics/terraform). When ORIGIN_AUTH is set, any
request without that exact value is refused (403), except the paths left open (the health check): the address of
Cloud Run serves nothing. Without ORIGIN_AUTH (locally, in the tests) nothing is checked.

A pure ASGI middleware (nothing buffered); the Streamlit example checks the headers of its session with `allowed`.
"""

from __future__ import annotations

import hmac
import os
from collections.abc import Iterable
from typing import Any

HEADER = "x-origin-auth"
REFUSED = b"Forbidden: open this page on https://unytics.io/bi-components/examples/\n"


def allowed(given: str | bytes | None, secret: str | None = None) -> bool:
    """Whether `given`, the value of X-Origin-Auth, is the secret (ORIGIN_AUTH by default); always, without a secret."""
    secret = os.environ.get("ORIGIN_AUTH") if secret is None else secret
    if not secret:
        return True
    given = given.encode() if isinstance(given, str) else (given or b"")
    return hmac.compare_digest(given, secret.encode())  # constant time


class OriginAuth:
    def __init__(self, app: Any, secret: str | None = None, open_paths: Iterable[str] = ()) -> None:
        self.app = app
        self.secret = os.environ.get("ORIGIN_AUTH") if secret is None else secret
        self.open_paths = frozenset(open_paths)

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if (not self.secret or scope["type"] not in ("http", "websocket") or scope.get("path") in self.open_paths
                or allowed(next((v for k, v in scope.get("headers") or () if k == HEADER.encode()), None), self.secret)):
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        await send({"type": "http.response.start", "status": 403, "headers": [
            (b"content-type", b"text/plain; charset=utf-8"), (b"cache-control", b"no-store"),
            (b"content-length", str(len(REFUSED)).encode())]})
        await send({"type": "http.response.body", "body": REFUSED})
