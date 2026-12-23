"""The playground page: a chat whose answers are written with the tools of the MCP server, its recorded
conversations (the files of data/, which record.py writes), and what it is told (GET /api/config). It is a host of
the chat kit, as any application would be: server.py mounts the routes of `create_chat_app` (bi_components.chat)
under the page, with the engines of the page and its `caller(request)` (`Playground.caller`, below), and declares
before them its own page on `/`, its own POST api/ask (agent.py: sign-in, quotas, the engine and the viewer of the
page, a title asked of the model), and its routes that are not the kit's (the account, api/run-schedules). Every
other route is the kit's: the queries of the dashboards of its panel (api/queries), the conversations of a signed-in
user (api/conversations, the engine and the example they went on from in their `metadata`), their dashboards and
the one the panel opens (api/artifacts), the skills (api/skills), and what the model receives (api/model-input, « How
it works »).

As in Claude: the messages stay in the page, and each visual of an answer (show_dashboard) is a sandboxed frame of
its own, under the text, with its figures frozen. A live dashboard (save_artifact) is shown in the panel, as on the
page of a saved artifact, and asks its figures with the rights of the viewer, by the engine they chose.

The interface is static/playground_ui.js and static/playground_ui.css: the public bricks of the chat kit
(`createChat` of `bi-components-chat.js` with `sidebar: false`, its thread, composer, visuals and panel;
`createClient` for the routes of the kit; the cards of the Artifacts and Skills views) with the playground's own shell
around them: its sidebar, its pages, its account menu, « How it works ». Every request of the page goes through one
function, with the ID token of the user. The kit comes from the Python package, which the app of the kit serves
under the page (`static/`, the folder of `bi_components.static_dir()`): the library of the page is always the one of
the package, from this origin. Its frames load the bi-components.js, layout.css and Inter next to it, and the page
links the chat.css of the same folder: the look of the page of a saved artifact too, and of the MCP App.

Delete this file, record.py, data/, static/playground_ui.* and the playground lines of server.py if you only want
the MCP server.
"""

from __future__ import annotations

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

import bi_components
from bi_components import Caller, Conversation, ConversationStore

from bi_components.errors import NotFound
from bi_components.mcp import SKILL_TOOLS, TOOLS
from accounts import Spaces, vault_from_env
from auth import Auth
from engines import Viewing

from sending import RateLimit, personal_destinations
from stores import OwnSpace, SharedArtifacts, seeded_conversation_store, shown_skills, usage_log, user_spaces
from usage import Usage, UserSends

HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
REPO_ROOT = HERE.parents[2]
DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
PRIVACY_URL = "https://unytics.io/privacy/#playground"
PRIVACY_URL_FR = "https://unytics.io/fr/confidentialite/#playground"
# Where the library of the package (bi_components.static_dir()) is served under the page, by the app of the chat kit
# (create_chat_app), and the modules of src/ (Cube), by server.py: the page and its interface name them relatively,
# so the playground works at any path
LIBRARY_FOLDER = f"static/{bi_components.__version__}"
SOURCE_FOLDER = "src"
# What every dashboard gets besides the components, their layout.css and Inter (embedDashboard gives them to each
# frame): nothing more. A model writes the tags in reading order and no CSS, and the colours are the default theme
# of the library. Stylesheets (.css) or classic scripts (.js) listed here would be downloaded by the frame, and by no
# one else. See docs/guides/model-in-your-app.md.
DASHBOARD_RESOURCES: list[str] = []
# What a link to the playground looks like when shared (LinkedIn, Slack, X)
TITLE = "BI Components playground: dashboards as code"
DESCRIPTION = "A chat whose model reads the figures, then draws them: frozen visuals in the thread, live dashboards in a panel, the tools of the MCP server, and a hostile dashboard being stopped by the sandbox."


# --- where the page imports BI Components from ---

def chat_address() -> str:
    """The address of the chat kit, `bi-components-chat.js`, relative to the interface (playground.js, next to the
    page): the page imports `createChat` from it; it imports the `bi-components-host.js` next to it, whose frames
    load the `bi-components.js` next to that."""
    return f"./{LIBRARY_FOLDER}/bi-components-chat.js"


def stylesheet_address() -> str:
    """The address of `chat.css` of the same folder, relative to the page: the look of the thread, of the visuals, of
    the cards of the dashboards, of the panel that shows one and of the chat kit, and Inter. The page of a saved
    artifact links the same file (conversation.css, its former name)."""
    return f"{LIBRARY_FOLDER}/chat.css"


def cube_address() -> str:
    """The address of the Cube engine (`createCubeEngine`): `src/connectors/cube.js` of the repository, which
    server.py serves under the page. The page imports it to ask Cube itself, never the frame."""
    return f"./{SOURCE_FOLDER}/connectors/cube.js"


def frame_resources(resources) -> list[str]:
    """Stylesheets (`.css`) and classic scripts (`.js`) every dashboard gets, by their URL: `resources` of `embedDashboard`."""
    resources = list(resources)
    for file in resources:
        if not isinstance(file, str) or not re.match(r"https?://[^/]", file) or not file.split("?", 1)[0].split("#", 1)[0].lower().endswith((".css", ".js")):
            raise ValueError(f"The iframe gets stylesheets (.css) and scripts (.js) by their full address, got {file!r}")
    return resources


def build_interface_js(template: Path = STATIC / "playground_ui.js", resources=(), account: Path = STATIC / "playground_account.js") -> str:
    """The interface as one ES module, served as a file: the template, filled in, and the account (sign-in on demand,
    Destinations, the Admin view) after it."""
    return (
        (template.read_text(encoding="utf-8") + account.read_text(encoding="utf-8"))
        .replace("__BI_COMPONENTS_CHAT__", chat_address())
        .replace("__BI_COMPONENTS_CUBE__", cube_address())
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
    `last_day`: the last day of the data of the engines of the server (demo_data.py); `conversations`: the recorded
    conversations (a ConversationStore of bi_components, which starts with the files of data/conversations).
    The accounts: `auth`, the sign-in (auth.py; off by default); `spaces`, the folders of the users (accounts.py);
    `usage`, their quotas and the logs of the Admin view (usage.py); `email`, `make(to)` of the email channel
    (sending.email_sender; None: email is off)."""

    def __init__(self, *, engines: Any, identity: Any, agent: Any, last_day: datetime.date, cube: Any = None, server: str = "FastAPI",
                 conversations: ConversationStore | None = None, auth: Auth | None = None, spaces: Spaces | None = None,
                 usage: Usage | None = None, email: Any = None, settings: dict | None = None):
        self.engines = engines
        self.conversations = conversations if conversations is not None else seeded_conversation_store("playground-conversations")
        self.last_day = last_day
        self.identity = identity
        self.agent = agent
        self.cube = cube
        self.server = server
        settings = settings or {}
        quotas = settings.get("quotas") or {}
        self.auth = auth if auth is not None else Auth()
        self.spaces = spaces if spaces is not None else user_spaces(vault_from_env())
        self.usage = usage if usage is not None else usage_log(limits=quotas, prices=settings.get("prices"))
        self.email = email
        self.max_destinations = int(quotas.get("destinations_per_user") or 10)
        self.max_schedules = int(quotas.get("schedules_per_user") or 10)
        self.rate = RateLimit()
        self._pages: dict[str, str] = {}   # the page, by the path it is served at

    @cached_property
    def interface_js(self) -> str:
        return build_interface_js(resources=DASHBOARD_RESOURCES)

    @property
    def interface_css(self) -> str:
        """What is the playground's own: the sidebar, the composer, the account menu, the dialog. It comes after the
        stylesheets of the library (`stylesheets()`), and may override them."""
        return (STATIC / "playground_ui.css").read_text(encoding="utf-8")

    def stylesheets(self) -> list[str]:
        """The stylesheets of the library the page links to: `chat.css` of the same folder as the components."""
        return [stylesheet_address()]

    def page_html(self, base: str = "/") -> str:
        """The page, the same at each of its addresses (the playground's root, new, chat/{id}, artifact/{id}, its
        Artifacts and Skills pages): every address in it starts at `base`, the path of the playground with its
        trailing slash, never at the address of the page. It names its script and stylesheet with a fingerprint of
        their content: a browser keeps them for good, and a new version gets a new address."""
        if base not in self._pages:
            self._pages[base] = self._page_html(base)
        return self._pages[base]

    def _page_html(self, base: str) -> str:
        script, style = fingerprint(self.interface_js), fingerprint(self.interface_css)
        at = html.escape(base)
        links = "\n".join(f'  <link rel="stylesheet" href="{at}{html.escape(url)}">' for url in self.stylesheets())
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
  <link rel="stylesheet" href="{at}playground.css?v={style}">
  <style>html, body {{ margin: 0; background: #faf9f5; }}</style>
</head>
<body>
  <div class="pg"></div>
  <script type="module">
    const base = {json.dumps(base).replace("<", "\\u003c")};
    const {{ startHttp }} = await import(`${{base}}playground.js?v={script}`);
    startHttp(document.querySelector(".pg"), {{ api: `${{base}}api` }});
  </script>
</body>
</html>
"""

    @property
    def artifacts(self) -> Any:
        """Where the dashboards of the panel are kept: those save_artifact saved for this page (GET api/artifacts/{id})."""
        return self.agent.artifacts

    # --- the skills: certified (skills/), demo (data/skills), and each user's own ---

    @property
    def certified_skills(self) -> Any:
        return getattr(self.agent, "certified_skills", None)

    @property
    def demo_skills(self) -> Any:
        return getattr(self.agent, "demo_skills", None)

    # --- who sends a request to the routes of the chat kit ---

    def caller(self, request: Any) -> Caller:
        """Who sends a request to a route of the chat kit (`create_chat_app`, server.py), once per request
        (`bi_components.Caller`): the engine and the viewer the page sends with its queries (`request.state.body`,
        the body of api/queries: `{engine, profile, queries}`, as the sandbox apps send it too), the user of the ID
        token of the request (auth.py), and their stores. A real application reads the viewer from the session.

        - `rights`: `Viewing(engine, rights of the viewer)`, which the engine of the page reads (engines/__init__.py);
          an unknown or missing viewer sees nothing (identity.py);
        - `artifacts`: theirs, then the recorded ones (`SharedArtifacts`): GET api/artifacts (theirs, signed in: the
          Artifacts view), api/artifacts/{id};
        - `skills`: the certified and demo ones, and theirs signed in: GET api/skills, api/skills/{id}, DELETE
          api/skills/{id} (theirs only: the others are read-only, 403), and the prompt of api/model-input;
        - `conversations`: theirs, signed in (GET, PUT, PATCH, DELETE api/conversations), the engine and the example
          each went on from in its `metadata`; none signed out: the page keeps them;
        - `destinations`, `personal_destinations`, `sends`, `schedules`: signed in, their webhooks, « My email », their
          sends and their schedules, within their quota (`OwnSpace`): api/destinations, api/artifacts/{id}/send,
          api/artifacts/{id}/schedules."""
        body = getattr(request.state, "body", None)
        body = body if isinstance(body, dict) else {}
        user = self.auth.optional_user(request.headers.get("authorization"))
        return self.person(user, self.spaces.of(user) if user is not None else None, body.get("engine"), body.get("profile"))

    def author_of(self, space: Any, schedule: Any) -> Caller:
        """The author of a schedule when it runs, without a request: the user of `space`, with the engine and the viewer
        of the page they saved it from."""
        user = space.user
        if user is None:
            raise NotFound("Sign in again: your account is not kept here any more")
        viewing = space.schedules().viewing_of(schedule.id)
        return self.person(user, space, viewing.get("engine"), viewing.get("profile"))

    def person(self, user: Any, space: Any, engine: Any, profile: Any) -> Caller:
        engine_id = self.engines.get(engine)[0]
        return Caller(rights=Viewing(engine_id, self.identity.rights(profile)), user=user.email if user is not None else None,
                      policy=OwnSpace(uid=user.uid if user is not None else None, usage=self.usage, rate=self.rate, max_destinations=self.max_destinations,
                                      max_schedules=self.max_schedules),
                      destinations=space.destinations if space is not None else None,
                      personal_destinations=personal_destinations(user, self.email) if user is not None else (),
                      sends=UserSends(self.usage, user.uid, user.email) if user is not None else None,
                      schedules=space.schedules({"engine": engine_id, "profile": profile}) if space is not None else None,
                      conversations=space.conversations if space is not None else None,
                      artifacts=SharedArtifacts(space.artifacts if space is not None else None, self.artifacts),
                      skills=shown_skills(self.certified_skills, self.demo_skills, space.skills if space is not None else None))

    @staticmethod
    def shown(conversation: Conversation) -> dict:
        """A conversation as the page reads it: its id, title and engine, its messages, and the history."""
        return {"id": conversation.id, "title": conversation.title, **conversation.metadata, "messages": conversation.messages,
                "history": conversation.history}

    @cached_property
    def recorded_conversations(self) -> list[dict]:
        """The recorded conversations, the most recent first (`list()` of the store, then `get()` of each): their
        visuals hold the figures the tools gave on a closed period, their artifacts are in the store of the dashboards
        (save_artifact), as for a conversation with a model."""
        return [self.shown(self.conversations.get(summary.id)) for summary in self.conversations.list()]

    @cached_property
    def recorded_artifacts(self) -> list[dict]:
        """The dashboards of the recorded conversations, for the Artifacts view, the most recent first: each as the
        list of the kit gives it (GET api/artifacts: its summary, with its outline and its outputs, read by the store
        when it was saved), the conversation it comes from, and whether it is certified."""
        # Certified: an example whose recording says so (record.py, "certified": True), reviewed and kept in the
        # repository for everyone. The others are demos: personal dashboards, shared to show what any user keeps
        certified = {conversation["id"] for conversation in self.recorded_conversations if conversation.get("certified")}
        holders: dict[str, dict] = {}
        for summary in self.conversations.list():
            for link in summary.artifacts:
                holders.setdefault(link["id"], {"id": summary.id, "title": summary.title})
        return [{**item.to_dict(), "conversation": holders[item.id], "certified": holders[item.id]["id"] in certified}
                for item in self.artifacts.list() if item.id in holders]

    def example_of(self, artifact: str) -> dict | None:
        """The recorded conversation an artifact comes from, {id, title}; None for any other artifact."""
        return next((item["conversation"] for item in self.recorded_artifacts if item["id"] == artifact), None)

    def config(self) -> dict:
        """What the interface shows and never changes during a visit (GET /api/config), besides what the routes of the
        kit give (api/settings, api/skills). Never the rules of a viewer."""
        # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
        contact_url = os.environ.get("CONTACT_URL")
        # What the playground keeps and for how long: the privacy policy, in French for a French browser
        privacy_url = os.environ.get("PRIVACY_URL")
        # Cube has its own copy of the orders, with the dates of the file: its dashboards open on its own period
        cube = [{"id": "cube", "name": self.cube.name, "description": self.cube.description, "url": self.cube.url,
                 **({"date_range": opening_range(self.cube.dates[1])} if getattr(self.cube, "dates", None) else {})}] if self.cube is not None else []
        return {
            "server": self.server,
            # The name of the connected model is in GET api/settings of the kit (`models`), the skills in GET api/skills
            "conversations": self.recorded_conversations,
            "artifacts": self.recorded_artifacts,   # the Artifacts view: a card per dashboard of the examples
            # The tools of the model (agent.py): those of the skills too when there are skills (a signed-in user may save
            # one), then save_artifact, which opens a dashboard in the panel
            "tools": [*(name for name in TOOLS if name not in SKILL_TOOLS or self.certified_skills is not None or self.demo_skills is not None), "save_artifact"],
            "mcp_url": self.agent.public_url,  # the same MCP server, for Claude or any client
            "logo": logo(),
            "links": {"docs": DOCS_URL, "guide": f"{DOCS_URL}guides/model-in-your-app/", "readme": f"{DOCS_URL}examples/code/server/", "source": f"{REPO_URL}/tree/main/docs/examples/server",
                      "privacy": privacy_url or PRIVACY_URL, "privacy_fr": privacy_url or PRIVACY_URL_FR},
            "contact": {
                "url": contact_url or f"{REPO_URL}/issues",
                "label": os.environ.get("CONTACT_LABEL", "Get in touch") if contact_url else "Open an issue on GitHub",
            },
            "profiles": self.identity.public_profiles(),
            # An engine such as the dbt Semantic Layer is not asked for its names before a visitor chooses it
            "engines": self.engines.choices(cube),
            # The period a live dashboard opens on: the last 26 whole weeks of the data, which end yesterday
            "date_range": opening_range(self.last_day),
            # The sign-in, on demand (auth.py): the public configuration of the Firebase web app, or None (off: the
            # actions that need an account say so)
            "auth": self.auth.config(),
            # Whether « My email » can send (SendGrid configured)
            "email": self.email is not None,
        }
