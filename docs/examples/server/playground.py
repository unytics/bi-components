"""The playground page: a chat whose answers are dashboards, its recorded conversations, and what it is told
(GET /api/config). Its queries go to POST /api/queries, its questions to POST /api/ask (server.py).

The interface is static/playground_ui.js and static/playground_ui.css. It imports `embedDashboard` from
`bi-components-host.js`, by its address: the build of the main branch, published with the documentation, or
BI_COMPONENTS_URL (the address of another bi-components.js: a released version on jsDelivr, or your own build
served locally). Its frames load the bi-components.js next to it, and the page links the conversation.css of the
same build. Two open-source fonts (OFL) are downloaded once from jsDelivr into .vendor_cache/ (git-ignored) and
embedded in the page.

Delete this file, conversations.py, static/playground_ui.* and the playground lines of server.py if you only want
the MCP server.
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import os
import re
import urllib.request
from functools import cached_property
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urljoin

from bi_components.views import extract_views

from conversations import CONVERSATIONS

HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
REPO_ROOT = HERE.parents[2]
VENDOR_CACHE = HERE / ".vendor_cache"
DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
# The build of the main branch, published with the documentation. A released version is on npm, so also at
# https://cdn.jsdelivr.net/npm/bi-components@1.12.0/dist/bi-components.js
COMPONENTS_URL = "https://unytics.io/bi-components/dist/bi-components.js"
# The days of the data of the recorded conversations: whole weeks, up to the last day of the orders
DATE_RANGE = ["2026-06-01", "2026-11-29"]
# What every dashboard gets besides the components and their layout.css (embedDashboard gives it to each frame):
# nothing more. A model writes the tags in reading order and no CSS, and the colours are the default theme of the
# library. Stylesheets (.css) or classic scripts (.js) listed here would be downloaded by the frame, and by no one
# else. See docs/guides/sandbox.md.
DASHBOARD_RESOURCES: list[str] = []
# Open-source fonts (OFL) embedded in the page, so the playground looks the same everywhere.
FONTS = {
    "BIC Sans": "https://cdn.jsdelivr.net/npm/@fontsource-variable/inter@5.3.0/files/inter-latin-wght-normal.woff2",
    "BIC Serif": "https://cdn.jsdelivr.net/npm/@fontsource-variable/source-serif-4@5.3.1/files/source-serif-4-latin-wght-normal.woff2",
}
# What a link to the playground looks like when shared (LinkedIn, Slack, X)
TITLE = "BI Components playground: AI-generated dashboards, safe to embed"
DESCRIPTION = "A chat that builds dashboards: see the conversations, the dashboards they produced, the HTML behind them, and a hostile dashboard being stopped by the sandbox."


# --- where the page imports BI Components from ---

def components_url() -> str:
    """The address of `bi-components.js` the frames load: `BI_COMPONENTS_URL`, or the build of the main branch.

    To try a change made to `src/`: `npm run build`, serve the repository (`python3 -m http.server 8000`), then
    `BI_COMPONENTS_URL=http://localhost:8000/dist/bi-components.js`."""
    return os.environ.get("BI_COMPONENTS_URL") or COMPONENTS_URL


def host_address(url: str = COMPONENTS_URL) -> str:
    """The address of `bi-components-host.js`, published next to `bi-components.js`: the page imports
    `embedDashboard` from it, and its frames load the `bi-components.js` next to it."""
    if not re.fullmatch(r"https?://[^/?#]+/(?:[^?#]*/)?bi-components\.js", url):
        raise ValueError(f"Give the full address of bi-components.js, got {url!r}")
    return url[: -len("bi-components.js")] + "bi-components-host.js"


def stylesheet_address(url: str = COMPONENTS_URL) -> str:
    """The address of `conversation.css` of the same build: the look of the thread, of the cards of the dashboards
    and of the panel that shows one. The page links to it, as a static page with BI Components does."""
    return host_address(url)[: -len("bi-components-host.js")] + "conversation.css"


def cube_address(url: str = COMPONENTS_URL) -> str:
    """The address of the Cube engine (`createCubeEngine`), published with the same build: `src/connectors/cube.js`,
    next to the folder `dist/` of `bi-components.js`. The page imports it to ask Cube itself, never the frame."""
    return urljoin(host_address(url), "../src/connectors/cube.js")


def frame_resources(resources) -> list[str]:
    """Stylesheets (`.css`) and classic scripts (`.js`) every dashboard gets, by their URL: `resources` of `embedDashboard`."""
    resources = list(resources)
    for file in resources:
        if not isinstance(file, str) or not re.match(r"https?://[^/]", file) or not file.split("?", 1)[0].split("#", 1)[0].lower().endswith((".css", ".js")):
            raise ValueError(f"The iframe gets stylesheets (.css) and scripts (.js) by their full address, got {file!r}")
    return resources


def download_bytes(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=30) as response:  # noqa: S310 - fixed https URLs written above
        return response.read()


def font_faces(cache_dir: Path = VENDOR_CACHE, fetch_bytes: Callable[[str], bytes] = download_bytes) -> str:
    """`@font-face` rules with the fonts inlined. A font that cannot be fetched is left to the system fonts."""
    rules = []
    for family, url in FONTS.items():
        path = cache_dir / re.sub(r"[^\w.@+-]", "_", url.split("://", 1)[1])
        try:
            if not path.exists():
                cache_dir.mkdir(parents=True, exist_ok=True)
                path.write_bytes(fetch_bytes(url))
            encoded = base64.b64encode(path.read_bytes()).decode()
        except Exception:  # noqa: BLE001 - the page falls back to system fonts
            continue
        rules.append(f'@font-face {{ font-family: "{family}"; font-style: normal; font-weight: 200 900; font-display: swap; src: url(data:font/woff2;base64,{encoded}) format("woff2"); }}')
    return "\n".join(rules)


def build_interface_js(
    template: Path = STATIC / "playground_ui.js", resources=(), url: str = COMPONENTS_URL,
    cache_dir: Path = VENDOR_CACHE, fetch_bytes: Callable[[str], bytes] = download_bytes,
) -> str:
    """The interface as one ES module, served as a file: the template, filled in."""
    return (
        template.read_text(encoding="utf-8")
        .replace("__BI_COMPONENTS_HOST__", host_address(url))
        .replace("__BI_COMPONENTS_CUBE__", cube_address(url))
        .replace("__RESOURCES__", json.dumps(frame_resources(resources)))
        .replace("__FONT_FACES__", json.dumps(font_faces(cache_dir, fetch_bytes)))
    )


def fingerprint(content: str) -> str:
    return hashlib.sha256(content.encode()).hexdigest()[:16]


def logo() -> str:
    svg = (REPO_ROOT / "docs" / "assets" / "bi_components_logo.svg").read_bytes()
    return f"data:image/svg+xml;base64,{base64.b64encode(svg).decode()}"


class Playground:
    """The page, and what it is told. `engines`: the engines of its account menu (engines/__init__.py); `identity`:
    its viewer profiles; `agent`: the model and its prompts (agent.py); `cube`: Cube, which the page asks itself."""

    def __init__(self, *, engines: Any, identity: Any, agent: Any, cube: Any = None, server: str = "FastAPI"):
        self.engines = engines
        self.identity = identity
        self.agent = agent
        self.cube = cube
        self.server = server

    @cached_property
    def interface_js(self) -> str:
        return build_interface_js(resources=DASHBOARD_RESOURCES, url=components_url())

    @property
    def interface_css(self) -> str:
        """What is the playground's own: the sidebar, the composer, the account menu, the dialog. It comes after the
        stylesheets of the library (`stylesheets()`), and may override them."""
        return (STATIC / "playground_ui.css").read_text(encoding="utf-8")

    def stylesheets(self) -> list[str]:
        """The stylesheets of the library the page links to: `conversation.css` of the same build as the components."""
        return [stylesheet_address(components_url())]

    @cached_property
    def page_html(self) -> str:
        """The page. It names its script and stylesheet with a fingerprint of their content: a browser keeps them for
        good, and a new version gets a new address."""
        script, style = fingerprint(self.interface_js), fingerprint(self.interface_css)
        links = "\n".join(f'  <link rel="stylesheet" href="{html.escape(url)}">' for url in self.stylesheets())
        return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BI Components playground</title>
  <meta name="description" content="{DESCRIPTION}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="BI Components">
  <meta property="og:title" content="{TITLE}">
  <meta property="og:description" content="{DESCRIPTION}">
  <meta property="og:image" content="{DOCS_URL}assets/social.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{TITLE}">
  <meta name="twitter:description" content="{DESCRIPTION}">
  <meta name="twitter:image" content="{DOCS_URL}assets/social.png">
  <link rel="icon" href="{logo()}">
{links}
  <link rel="stylesheet" href="playground.css?v={style}">
  <style>html, body {{ margin: 0; background: #faf9f5; }}</style>
</head>
<body>
  <div class="pg"></div>
  <script type="module">
    import {{ startHttp }} from "./playground.js?v={script}";
    startHttp(document.querySelector(".pg"), {{ api: "api" }});
  </script>
</body>
</html>
"""

    def views_token(self, dashboard: str) -> str | None:
        """The token of the views of a dashboard, checked by the exploration engine; None without views (or without
        the engine)."""
        views = extract_views(dashboard)[1]
        if not views or "explore" not in self.engines:
            return None
        return self.engines.running["explore"].registry.register(views)

    @cached_property
    def recorded_conversations(self) -> list[dict]:
        """The recorded conversations, each dashboard with the token of its views: the page sends it with its queries."""
        found = []
        for conversation in CONVERSATIONS:
            messages = []
            for message in conversation["messages"]:
                dashboard = message.get("dashboard")
                token = self.views_token(dashboard["html"]) if dashboard else None
                messages.append({**message, "dashboard": {**dashboard, "views": token}} if token else message)
            found.append({**conversation, "messages": messages})
        return found

    def config(self) -> dict:
        """What the interface shows and never changes during a visit (GET /api/config). Never the rules of a viewer."""
        # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
        contact_url = os.environ.get("CONTACT_URL")
        cube = [{"id": "cube", "name": self.cube.name, "description": self.cube.description, "url": self.cube.url,
                 "system_prompt": self.agent.system_prompt("cube")}] if self.cube is not None else []
        return {
            "server": self.server,
            "model": self.agent.name,  # the name of the connected model: the reply box then asks it
            "conversations": self.recorded_conversations,
            "system_prompt": self.agent.system_prompt(),
            "logo": logo(),
            "links": {"docs": DOCS_URL, "guide": f"{DOCS_URL}guides/generative-ai/", "source": f"{REPO_URL}/tree/main/docs/examples/server"},
            "contact": {
                "url": contact_url or f"{REPO_URL}/issues",
                "label": os.environ.get("CONTACT_LABEL", "Get in touch") if contact_url else "Open an issue on GitHub",
            },
            "profiles": self.identity.public_profiles(),
            # Cube is asked by the page: its address, and the prompt a model gets for it. With exploration, the
            # prompt also tells the model how to write a view
            "engines": [{**choice, "system_prompt": self.agent.system_prompt("explore")} if choice["id"] == "explore" and not choice.get("disabled") else choice
                        for choice in self.engines.choices(cube)],
            "date_range": DATE_RANGE,
        }
