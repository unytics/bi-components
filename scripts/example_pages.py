"""The head of the example pages, and the codes of the examples spelled out: used by mkdocs_hooks.py.

A code such as `2 · B` answers the two questions of Get started: who writes the tags (1, 2, 3) and who answers the
queries (A, B, C). Alone, it says nothing: wherever the site shows one, on the cards of the gallery
(`<span class="ex-card__tag">2 · B</span>` in docs/examples/_cards/) and at the top of each example page, it is
followed by the names of its guides, each a link: `2 · A model in your app`, `B · Your server`.

Each example page (PAGES) also gets, under its title, the screenshot of its card (docs/assets/examples/, the light
one: the site has no dark palette), a link to the app online. The title loses its code, spelled out below it; the
menu keeps it, where it tells two versions of an example apart. The READMEs on GitHub are unchanged.
"""

import html
import re

# The guides of the two questions, as the menu names them (mkdocs.yml, Guides)
GUIDES = {
    "1": ("1 · Your page or app", "guides/page-or-app/"),
    "2": ("2 · A model in your app", "guides/model-in-your-app/"),
    "3": ("3 · Claude and ChatGPT", "guides/claude-chatgpt/"),
    "A": ("A · On a file", "guides/on-a-file/"),
    "B": ("B · Your server", "guides/your-server/"),
    "C": ("C · Semantic layers and hosted engines", "guides/semantic-layers/"),
}

LIVE = "https://unytics.io/bi-components/examples/"
SOURCE = "https://github.com/unytics/bi-components/tree/main/docs/examples/"

# Each example page: its code, the screenshot of its card (under docs/assets/), where the screenshot leads (the
# main link of the page: the app online; its source when it has none; `#dashboard` when the page is the app
# itself: its first dashboard) and the text of the screenshot, for whoever cannot see it.
PAGES = {
    "examples/outputs/README.md": ("2 · B", "examples/outputs-complete.jpg", LIVE + "playground/chat/outputs-complete",
                                   "One dashboard, every output: a tab per output"),
    "examples/code/outputs-complete.md": ("2 · B", "examples/outputs-complete.jpg", LIVE + "playground/chat/outputs-complete",
                                    "One dashboard, every output: a tab per output"),
    "examples/code/outputs-email.md": ("2 · B", "examples/outputs-email.jpg", LIVE + "playground/chat/outputs-email",
                                    "The email of the monthly sales, with its attachments"),
    "examples/code/outputs-teams.md": ("2 · B", "examples/outputs-teams.jpg", LIVE + "playground/chat/outputs-teams",
                                    "The Teams card of the monthly sales"),
    "examples/code/outputs-slack.md": ("2 · B", "examples/outputs-slack.jpg", LIVE + "playground/chat/outputs-slack",
                                    "The Slack message of the monthly sales"),
    "examples/code/outputs-google-chat.md": ("2 · B", "examples/outputs-google-chat.jpg", LIVE + "playground/chat/outputs-google-chat",
                                    "The Google Chat card of the monthly sales"),
    "examples/code/outputs-xlsx.md": ("2 · B", "examples/outputs-xlsx.jpg", LIVE + "playground/chat/outputs-xlsx",
                                    "The Excel file of the monthly sales"),
    "examples/code/outputs-png.md": ("2 · B", "examples/outputs-png.jpg", LIVE + "playground/chat/outputs-png",
                                    "A chart as a PNG image"),
    "examples/code/server.md": ("2 · B", "examples/playground.jpg", LIVE + "playground/",
                                "The playground: a conversation whose answers are dashboards"),
    "examples/code/sales-dashboard.md": ("1 · A", "examples/sales-dashboard.jpg", LIVE + "sales-dashboard/",
                                         "The sales dashboard: score cards, charts, a table and filters"),
    "examples/code/sales-dashboard-sandbox.md": ("2 · A", "examples/sales-dashboard.jpg", LIVE + "sales-dashboard/",
                                                 "The sales dashboard: score cards, charts, a table and filters"),
    "examples/code/measures-explorer.md": ("1 · A", "examples/measures-explorer.jpg", LIVE + "measures-explorer/",
                                          "The measures explorer: every measure, by every dimension"),
    "examples/code/custom-components.md": ("1 · A", "examples/custom-components.jpg", LIVE + "custom-components/",
                                           "Components of your own: maps, a map on OpenStreetMap tiles, a beeswarm, bars"),
    "examples/code/custom-bundle.md": ("1 · A", "examples/custom-bundle.jpg", LIVE + "custom-bundle/",
                                       "A bundle of your own: key figures, bars against targets, a leaderboard and a table"),
    "examples/code/ai-sdk.md": ("2 · B", "examples/ai-sdk.jpg", LIVE + "ai-sdk/live",
                                "A chat on the Vercel AI SDK, a dashboard in its answer"),
    "examples/code/open-webui.md": ("2 · B", "open-webui.png", SOURCE + "open-webui",
                                    "Open WebUI, a dashboard in its answer"),
    "examples/generative-ui/README.md": ("2 · A", "examples/generative-ui.jpg", "markdoc.html",
                                         "The recorded conversation in Markdoc: figures in the sentences, charts"),
    "examples/conference-proposals.md": ("1 · A", "examples/conference-proposals.jpg", "#conference-proposals",
                                         "The dashboard of the conference proposals"),
    "examples/code/sandbox-semantic-layer.md": ("2 · B", "examples/sandbox-semantic-layer.jpg",
                                                LIVE + "sandbox-semantic-layer/",
                                                "A model-written dashboard on named measures, in its Host"),
    "examples/code/sandbox-direct-queries.md": ("2 · A", "examples/sandbox-direct-queries.jpg",
                                                LIVE + "sandbox-direct-queries/",
                                                "A model-written dashboard with direct SQL, in its Host"),
    "examples/fastapi-direct.md": ("1 · B", "examples/fastapi.jpg", "#dashboard",
                                   "The dashboard answered by the FastAPI server"),
    "examples/code/fastapi-sandbox.md": ("2 · B", "examples/fastapi.jpg", LIVE + "fastapi-direct/",
                                         "The dashboard answered by the FastAPI server"),
    "examples/cube.md": ("1 · B, C", "examples/cube.jpg", "#from-the-browser", "The dashboard answered by Cube"),
    "examples/code/cube.md": ("1 · B", "examples/cube.jpg", LIVE + "cube/", "The dashboard answered by Cube"),
    "examples/code/cube-sandbox.md": ("2 · C", "examples/cube.jpg", LIVE + "cube/", "The dashboard answered by Cube"),
    "examples/code/supabase.md": ("1 · C", "examples/supabase.jpg", LIVE + "supabase/",
                                  "The dashboard on Supabase, with two accounts"),
    "examples/code/supabase-sandbox.md": ("2 · C", "examples/supabase.jpg", LIVE + "supabase/",
                                          "The dashboard on Supabase, with two accounts"),
    "examples/code/react-static.md": ("1 · A", "examples/react.jpg", LIVE + "react-sandbox/",
                                      "The dashboard in a React app"),
    "examples/code/react-sandbox.md": ("2 · B", "examples/react.jpg", LIVE + "react-sandbox/",
                                       "The dashboard in a React app"),
    "examples/code/vue-static.md": ("1 · A", "examples/vue.jpg", LIVE + "vue-static/", "The dashboard in a Vue app"),
    "examples/code/vue-sandbox.md": ("2 · B", "examples/vue.jpg", LIVE + "vue-static/", "The dashboard in a Vue app"),
    "examples/code/svelte-static.md": ("1 · A", "examples/svelte.jpg", LIVE + "svelte-static/",
                                       "The dashboard in a SvelteKit app"),
    "examples/code/svelte-sandbox.md": ("2 · B", "examples/svelte.jpg", LIVE + "svelte-static/",
                                        "The dashboard in a SvelteKit app"),
    "examples/code/docusaurus.md": ("1 · A", "examples/docusaurus.jpg", LIVE + "docusaurus/",
                                    "A page of measures documentation in Docusaurus"),
    "examples/code/streamlit.md": ("2 · B", "examples/streamlit.jpg", LIVE + "streamlit/",
                                   "The Streamlit app: a conversation and a dashboard"),
}

_CODE = re.compile(r"(?:([123])\s*·\s*)?([ABC])")
# A code at the end of a title, or before its colon: "Sales dashboard · 1 · A", "Playground · 2 · B: the server"
_TITLE_CODE = re.compile(r"\s·\s[123]\s·\s[ABC](?:,\s(?:[123]\s·\s)?[ABC])*")
_H1 = re.compile(r"(<h1\b[^>]*>)(.*?)(</h1>)", re.S)
_CARD_TAG = re.compile(r'<span class="ex-card__tag">([^<]+)</span>')


def keys(code):
    """The guides of a code, writers first: "1 · A, 2 · B" gives 1, 2, A, B; "1 · B, C" gives 1, B, C."""
    writers, answerers, writer = [], [], None
    for part in code.split(","):
        match = _CODE.fullmatch(part.strip())
        if not match:
            raise ValueError(f"not a code: {code!r}")
        writer = match.group(1) or writer
        for key, found in ((writer, writers), (match.group(2), answerers)):
            if key and key not in found:
                found.append(key)
    return writers + answerers


def spelled(code, root, card=False):
    """The code, then the name of each of its guides, each a link (root: the way from the page to the site)."""
    links = "".join(f'<a class="ex-setup__guide" href="{root}{GUIDES[key][1]}">{html.escape(GUIDES[key][0])}</a>'
                    for key in keys(code))
    css = "ex-setup ex-setup--card" if card else "ex-setup"
    return f'<span class="{css}"><span class="ex-setup__code">{html.escape(code)}</span>{links}</span>'


def root_of(url):
    """The way from a page (its address in the site, `examples/code/server/`) back to the root of the site."""
    return "../" * url.count("/") if url else ""


def head(src_uri, root):
    """The head of an example page: its code spelled out, then its screenshot, a link to the app."""
    code, picture, href, alt = PAGES[src_uri]
    if href.startswith("#"):
        caption = "Live on this page"
    elif href.startswith(SOURCE):
        caption = "Source on GitHub, no app online"
    else:
        caption = "Open live"
    return (f'<div class="ex-head">'
            f'<p class="ex-head__setup">{spelled(code, root)}</p>'
            f'<a class="ex-head__shot" href="{html.escape(href)}">'
            f'<img src="{root}assets/{picture}" alt="{html.escape(alt)}. {caption}" width="1200" height="750">'
            f'<span class="ex-head__open" aria-hidden="true">{caption}</span></a></div>')


def page_content(content, src_uri, url):
    """The HTML of a page, with the codes of the cards spelled out and, on an example page, its head."""
    root = root_of(url)
    content = _CARD_TAG.sub(lambda match: spelled(match.group(1), root, card=True), content)
    if src_uri in PAGES:
        def title(match):
            start, text, end = match.groups()
            return start + _TITLE_CODE.sub("", text, count=1) + end + head(src_uri, root)
        content = _H1.sub(title, content, count=1)
    return content
