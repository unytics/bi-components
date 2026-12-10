"""The page of a saved artifact, PUBLIC_URL/artifacts/{id}: a Host, as every page of the examples that shows HTML
written by a model. It shows the artifact in the sandboxed frame of embedDashboard (static/artifact.js), where the
scripts of the model run, with no access to this origin, its cookies or its API, and answers the queries of the
frame through PUBLIC_URL/api/queries with the rights of whoever opens the page. The HTML of the artifact is data of
the page (JSON), never its markup. Delete this file with save_artifact (tools.py) if you do not save artifacts.
"""

from __future__ import annotations

import html as html_text
import json
from typing import Any

# The policy of the page. Scripts: the files of this server, and inline scripts, which the page itself has none of:
# a frame whose document is given inline (srcdoc) inherits the policy of its parent, and the frame of embedDashboard
# runs the inline scripts of the dashboard (its own policy, buildCsp, keeps them from the network).
POLICY = "; ".join([
    "default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
])
# no-transform: a proxy keeps the page as it is. Cloudflare injects no script into it (Web Analytics, its beacon,
# which the policy above would refuse); refer to developers.cloudflare.com/web-analytics/faq.
HEADERS = {"Content-Security-Policy": POLICY, "Cache-Control": "no-store, no-transform", "X-Content-Type-Options": "nosniff"}


def in_script(value: Any) -> str:
    """JSON in a <script type="application/json">: nothing in it can close the element or open a comment."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def artifact_page(saved: dict, versions: int, base: str) -> str:
    """The Host page of a saved artifact: its title and version, and artifact.js, which shows the HTML (given as
    JSON) in the sandboxed frame of embedDashboard, and sends its queries to `base`/api/queries."""
    title = html_text.escape(saved["title"])
    latest = saved["version"] == versions
    version = f"Version {saved['version']} of {versions}" + ("" if latest else f' · <a href="{base}/artifacts/{saved["id"]}">the latest</a>')
    data = {
        "title": saved["title"],
        "html": saved["html"],
        "queries": f"{base}/api/queries",
        "resources": [f"{base}/static/fonts/inter.css", f"{base}/static/fonts/inter-latin-wght-normal.woff2"],
    }
    return "\n".join([
        "<!doctype html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{title}</title>",
        f'<link rel="stylesheet" href="{base}/static/fonts/inter.css">',
        "<style>",
        "body { margin: 0; font-family: var(--bic-font, system-ui, sans-serif); color: #1f2937; background: #fff; }",
        "header { padding: 16px 24px 8px; } h1 { margin: 0 0 4px; font-size: 1.25rem; } header p { margin: 0; color: #6b7280; font-size: 0.875rem; }",
        "#artifact { padding: 0 8px 16px; } #artifact iframe { width: 100%; border: 0; }",
        "</style>",
        f'<script type="module" src="{base}/artifact.js"></script>',
        "</head>",
        "<body>",
        "<header>",
        f"<h1>{title}</h1>",
        f'<p>{version} · saved {html_text.escape(saved["created_at"])}<span id="computed"></span></p>',
        "</header>",
        '<main id="artifact"></main>',
        f'<script type="application/json" id="artifact-data">{in_script(data)}</script>',
        "</body>",
        "</html>",
    ]) + "\n"
