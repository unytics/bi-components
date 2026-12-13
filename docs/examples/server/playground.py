"""The playground page: a chat whose answers are written with the tools of the MCP server, its recorded
conversations, and what it is told (GET /api/config). Its questions go to POST /api/ask (agent.py), the queries of
the dashboards of its panel to POST /api/queries (server.py).

As in Claude: the messages stay in the page, and each visual of an answer (show_dashboard) is a sandboxed frame of
its own, under the text, with its figures frozen. A live dashboard (save_artifact) is shown in the panel, as on the
page of a saved artifact, and asks its figures with the rights of the viewer, by the engine they chose.

The interface is static/playground_ui.js and static/playground_ui.css. It imports `embedDashboard` from
`bi-components-host.js`, by its address: the build of the main branch, published with the documentation, or
BI_COMPONENTS_URL (the address of another bi-components.js: a released version on jsDelivr, or your own build
served locally). Its frames load the bi-components.js, layout.css and Inter next to it, and the page links the
conversation.css of the same build: the look of the page of a saved artifact, and of the MCP App.

Delete this file, conversations.py, static/playground_ui.* and the playground lines of server.py if you only want
the MCP server.
"""

from __future__ import annotations

import asyncio
import base64
import datetime
import hashlib
import html
import json
import os
import re
from functools import cached_property
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

from bi_components import Conversation, ConversationStore

from agent import MODEL_TOOLS, recorded_model
from conversations import CONVERSATIONS
from stores import conversation_store

HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
REPO_ROOT = HERE.parents[2]
DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
# The build of the main branch, published with the documentation. A released version is on npm, so also at
# https://cdn.jsdelivr.net/npm/bi-components@1.15.0/dist/bi-components.js
COMPONENTS_URL = "https://unytics.io/bi-components/dist/bi-components.js"
# What every dashboard gets besides the components, their layout.css and Inter (embedDashboard gives them to each
# frame): nothing more. A model writes the tags in reading order and no CSS, and the colours are the default theme
# of the library. Stylesheets (.css) or classic scripts (.js) listed here would be downloaded by the frame, and by no
# one else. See docs/guides/model-in-your-app.md.
DASHBOARD_RESOURCES: list[str] = []
# Who the recorded conversations were held by: their frozen figures are those this viewer read
RECORDED_PROFILE = "global_hq"
# What a link to the playground looks like when shared (LinkedIn, Slack, X)
TITLE = "BI Components playground: dashboards as code"
DESCRIPTION = "A chat whose model reads the figures, then draws them: frozen visuals in the thread, live dashboards in a panel, the tools of the MCP server, and a hostile dashboard being stopped by the sandbox."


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
    """The address of `conversation.css` of the same build: the look of the thread, of the visuals, of the cards of
    the dashboards and of the panel that shows one, and Inter. The page links to it, as the page of a saved
    artifact does."""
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


def build_interface_js(template: Path = STATIC / "playground_ui.js", resources=(), url: str = COMPONENTS_URL) -> str:
    """The interface as one ES module, served as a file: the template, filled in."""
    return (
        template.read_text(encoding="utf-8")
        .replace("__BI_COMPONENTS_HOST__", host_address(url))
        .replace("__BI_COMPONENTS_CUBE__", cube_address(url))
        .replace("__RESOURCES__", json.dumps(frame_resources(resources)))
    )


def opening_range(last_day: datetime.date, weeks: int = 26) -> list[str]:
    """The period a live dashboard opens on: the last `weeks` whole weeks (Monday to Sunday) of the data, up to the
    last Sunday on or before `last_day`."""
    end = last_day - datetime.timedelta(days=last_day.isoweekday() % 7)
    return [(end - datetime.timedelta(days=7 * weeks - 1)).isoformat(), end.isoformat()]


def fingerprint(content: str) -> str:
    return hashlib.sha256(content.encode()).hexdigest()[:16]


def logo() -> str:
    svg = (REPO_ROOT / "docs" / "assets" / "bi_components_logo.svg").read_bytes()
    return f"data:image/svg+xml;base64,{base64.b64encode(svg).decode()}"


class Playground:
    """The page, and what it is told. `engines`: the engines of its account menu (engines/__init__.py); `identity`:
    its viewer profiles; `agent`: the model and its prompts (agent.py); `cube`: Cube, which the page asks itself;
    `last_day`: the last day of the data of the engines of the server (demo_data.py); `conversations`: where the
    recorded conversations are kept once replayed (a ConversationStore of bi_components)."""

    def __init__(self, *, engines: Any, identity: Any, agent: Any, last_day: datetime.date, cube: Any = None, server: str = "FastAPI",
                 conversations: ConversationStore | None = None):
        self.engines = engines
        self.conversations = conversations if conversations is not None else conversation_store("playground-conversations")
        self.last_day = last_day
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

    @property
    def artifacts(self) -> Any:
        """Where the dashboards of the panel are kept: those save_artifact saved for this page (GET api/artifacts/{id})."""
        return self.agent.artifacts

    def replay(self, conversation: dict) -> Conversation:
        """A recorded conversation, through the loop and the tools of a connected model (agent.py): its steps are those
        of a recorded model. Its messages are what the page shows of each answer; its metadata keeps the history a
        model would read to go on (`history`), and the engine; its artifacts, those save_artifact saved."""
        replayed = Conversation(id=conversation["id"], title=conversation["title"],
                                metadata={key: value for key, value in conversation.items() if key not in ("id", "title", "messages")})
        history: list[dict] = []
        for message in conversation["messages"]:
            if message["role"] == "user":
                history.append({"role": "user", "content": message["text"]})
                replayed.add_message({"role": "user", "text": message["text"]})
                continue
            answer = asyncio.run(self.agent.turn(recorded_model(message["steps"]), history, conversation.get("engine"), RECORDED_PROFILE))
            replayed.add_message({"role": "assistant", "parts": answer["parts"]})
            for part in answer["parts"]:
                if part["type"] == "artifact":
                    replayed.add_artifact(self.artifacts.get(part["id"], part["version"]))
        replayed.metadata["history"] = history
        return replayed

    @staticmethod
    def shown(conversation: Conversation) -> dict:
        """A conversation as the page reads it: its id, title and engine, its messages, and the history."""
        metadata = {key: value for key, value in conversation.metadata.items() if key != "history"}
        return {"id": conversation.id, "title": conversation.title, **metadata, "messages": conversation.messages,
                "history": conversation.metadata.get("history", [])}

    @cached_property
    def recorded_conversations(self) -> list[dict]:
        """The recorded conversations, replayed once and kept in `conversations`: their visuals hold the figures the
        tools gave, their artifacts are saved (save_artifact), as for a conversation with a model. In the order of
        conversations.py."""
        for conversation in CONVERSATIONS:
            self.conversations.save(self.replay(conversation))
        return [self.shown(self.conversations.get(conversation["id"])) for conversation in CONVERSATIONS]

    def config(self) -> dict:
        """What the interface shows and never changes during a visit (GET /api/config). Never the rules of a viewer."""
        # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
        contact_url = os.environ.get("CONTACT_URL")
        # Cube has its own copy of the orders, with the dates of the file: its dashboards open on its own period
        cube = [{"id": "cube", "name": self.cube.name, "description": self.cube.description, "url": self.cube.url,
                 **({"date_range": opening_range(self.cube.dates[1])} if getattr(self.cube, "dates", None) else {})}] if self.cube is not None else []
        return {
            "server": self.server,
            "model": self.agent.name,  # the name of the connected model: the reply box then asks it
            "conversations": self.recorded_conversations,
            "system_prompt": self.agent.system_prompt(),
            "tools": list(MODEL_TOOLS),
            "logo": logo(),
            "links": {"docs": DOCS_URL, "guide": f"{DOCS_URL}guides/model-in-your-app/", "readme": f"{DOCS_URL}examples/code/server/", "source": f"{REPO_URL}/tree/main/docs/examples/server"},
            "contact": {
                "url": contact_url or f"{REPO_URL}/issues",
                "label": os.environ.get("CONTACT_LABEL", "Get in touch") if contact_url else "Open an issue on GitHub",
            },
            "profiles": self.identity.public_profiles(),
            # What bi_components_reference answers with each engine is asked when the Prompt view shows it (api/reference):
            # an engine such as the dbt Semantic Layer is not asked for its names before a visitor chooses it
            "engines": self.engines.choices(cube),
            # The period a live dashboard opens on: the last 26 whole weeks of the data, which end yesterday
            "date_range": opening_range(self.last_day),
        }
