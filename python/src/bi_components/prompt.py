"""What a model that writes a dashboard in its answer is told, and how its answer is read: `HtmlPrompt`.

    from bi_components.prompt import HtmlPrompt

    prompt = HtmlPrompt.for_engine(engine, setup="sandbox")     # the instructions, the tags, the names of the engine
    reply = ask(system=prompt.system(), messages=messages)        # your model, any provider
    html, text = prompt.extract(reply)                            # the ```html block, and the text a person reads
    result = Artifact(html=html).validate(engine, setup="sandbox")
    if not result["ok"]:
        messages.append({"role": "user", "content": prompt.correction(result["errors"])})

For a model that answers with one block of HTML and calls no tool. A model that calls the tools of an MCP server
(`bi_components.agent`) is told the instructions of the server instead (`create_mcp_server(..., instructions=...)`):
it reads the names of the data with the tool describe_data, the tags with bi_components_reference, and its mistakes
in the refusals of the tools. This prompt carries the data dictionary itself (`system()`): it has no tool to ask.
`MODEL_WARNINGS`: the warnings of the validator that are mistakes when a model writes the page.

Ports of `src/conversation.js`: the cases of tests/fixtures/conversation.json run in both languages.
See docs/examples/server (tools.py, agent.py) and the Streamlit example (docs/examples/streamlit).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .measures import Measures, _measures_text
from .validate import _built_file, _load_manifest
from ._components import with_components

__all__ = ["HtmlPrompt", "DEFAULT_INSTRUCTIONS", "MODEL_WARNINGS"]

# What a model is told besides the tags and the names. The same text as in src/conversation.js.
DEFAULT_INSTRUCTIONS = """You build dashboards with BI Components for people who do not code.

Answer with one or two plain sentences, then ONE block of HTML in ```html fences. No explanation of the code.

- The HTML is a fragment: no <html>, <head> or <body>. It runs in a sandboxed frame that loads nothing: no external script, style, image or font.
- Use only the names of the data dictionary below. Any other measure or dimension is refused.
- Keep each chart to one or two measures.
- When asked to change the dashboard, answer with the whole dashboard again.
- When you comment on figures, write a <bi-markdown> after the components it comments on, with a <bi-value> for every figure: never type a number you read in the text."""

# The warnings that are mistakes when a model writes the page: it has no elements or attributes of its own
# (markdown-figure: a figure typed in the text of a <bi-markdown>, which a <bi-value> would compute)
MODEL_WARNINGS = ("unknown-tag", "unknown-attribute", "markdown-figure")
MAX_PROBLEMS = 20
NO_HTML = {"code": "no-html", "line": None, "message": "The answer has no HTML block."}
_BLOCK = re.compile(r"```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:```|\Z)")


def _measures(measures: Any) -> Measures:
    return Measures.load(measures if isinstance(measures, (Measures, dict, str, Path)) else str(measures))


def _names(values: Any) -> list[str]:
    return [name for name in values if isinstance(name, str)] if isinstance(values, list) else []


def _dictionary_text(*, measures: Any = None, capabilities: dict | None = None, dictionary: dict | None = None) -> str:
    """The data dictionary as text, from a file of measures (a `Measures`, its JSON, or a path), the capabilities of
    an engine, or a dictionary of names `{"measures", "dimensions", "attributes", "synonyms"}`."""
    if measures:
        return _measures(measures).prompt_text()
    if capabilities:
        found = capabilities.get("dictionary") if isinstance(capabilities.get("dictionary"), dict) else {}
        return _measures_text({
            "measures": [item for item in found.get("measures") or [] if isinstance(item, dict)],
            "dimensions": [item for item in found.get("dimensions") or [] if isinstance(item, dict)],
            "params": capabilities.get("params") if isinstance(capabilities.get("params"), dict) else {},
        })
    if dictionary:
        synonyms = dictionary.get("synonyms") if isinstance(dictionary.get("synonyms"), dict) else {}

        def item(name: str) -> dict:
            words = [word for word, target in synonyms.items() if target == name]
            return {"name": name, "synonyms": words} if words else {"name": name}

        return _measures_text({
            "measures": [item(name) for name in _names(dictionary.get("measures"))],
            "dimensions": [item(name) for name in _names(dictionary.get("dimensions")) + _names(dictionary.get("attributes"))],
        })
    return ""


def _html_system_prompt(*, instructions: str = DEFAULT_INSTRUCTIONS, reference: str | None = None, dictionary: str = "") -> str:
    """`HtmlPrompt.system`: the instructions, the reference of the tags (`components-reference.txt` by default), the
    dictionary (`htmlSystemPrompt` of src/conversation.js)."""
    if reference is None:
        reference = _built_file("components-reference.txt").read_text(encoding="utf-8")
    dictionary = dictionary.strip() or "No dictionary was given."
    return "\n\n".join([instructions.strip(), reference.strip(), f"## Data dictionary\n\n{dictionary}"])


# The reference of the tags for a model: a port of componentsReference (src/manifest.js), for the capabilities of an
# engine. Without them, it is `components-reference.txt`. python/tests/test_prompt.py compares the two.
_KINDS = (("chart", "Charts"), ("value", "Key figures"), ("table", "Tables"), ("filter", "Filters"), ("layout", "Layout"), ("static", "Rows of the page"), ("source", "Data sources"), ("explore", "Explore a table"), ("output", "Outputs"))
# SCRIPT_INTRO of src/manifest.js
_SCRIPT_INTRO = (
    'Text, lists, charts or sections that depend on the figures: one <script type="dashboard">, run by the '
    "dashboard and by every output (they ignore any other script). The body of an async function, plain JavaScript "
    "with two objects. `dashboard`, read only: const { rows, columns } = await dashboard.query({ measures: "
    "['revenue'], dimensions: ['country'], sort_by: 'revenue', limit: 5 }), with the filters of the page "
    "(Promise.all for several; 5 rounds, 20 queries at most); format(value, 'eur'), 'pct' takes a ratio; "
    "escape(text), for each value written in innerHTML; filters.get(name). `document`, the standard DOM: "
    "textContent, innerHTML (components too: each asks its query, 20 at most; none filters on a value by itself, "
    "but by a param-* the engine has), remove(), setAttribute('subject', ...) on an output. Refused: fetch, "
    "timers, events, Intl, toLocaleString, localeCompare. new Date() is today at 00:00 UTC."
)
# The words of the Outputs group, before its tags (OUTPUTS_INTRO of src/manifest.js)
_OUTPUTS_INTRO = (
    "One page, several outputs: the content first, ids on what an output takes, then one output tag per channel at the end of the page. "
    "They draw nothing in the dashboard. Filters are frozen at their default. for=\"xlsx\" (or dashboard, email, teams, slack, google_chat, png, "
    "an output #id) on any element keeps it to those outputs. In subject, title, text and file-name, {period}, {as_of} and {title} are "
    "replaced: never write a figure there."
)


def _accepted(capabilities: dict | None, setup: str | None) -> dict:
    modes = capabilities.get("modes") if isinstance(capabilities, dict) and isinstance(capabilities.get("modes"), list) else None
    views = capabilities.get("views") if isinstance(capabilities, dict) and isinstance(capabilities.get("views"), dict) else None
    return {"table": modes is None or "table" in modes, "semantic": modes is None or "semantic" in modes, "sources": modes is None, "sandbox": setup == "sandbox", "views": views}


def _views_taken(item: dict, engine: dict) -> bool:
    """<source-view>, when the engine takes views (`views` in its capabilities)."""
    return item.get("sandbox") == "engine" and bool(engine["views"])


def _views_text(views: dict) -> str:
    tables = list(views["tables"]) if isinstance(views.get("tables"), dict) else []
    dialect = f" Write it in {views['dialect']} SQL." if isinstance(views.get("dialect"), str) and views["dialect"] else ""
    reads = f" It reads {', '.join(tables)}." if tables else ""
    return f"{dialect}{reads}"


def _takes(item: dict, engine: dict) -> bool:
    if engine["sandbox"] and item.get("sandbox") and not _views_taken(item, engine):
        return False
    if not engine["table"] and (item.get("only") == "table" or item.get("type") in ("table", "sql")):
        return False
    return engine["semantic"] or item.get("only") != "semantic"


def _describe(name: str, attribute: dict, engine: dict) -> str:
    values = f" ({' | '.join(attribute['values'])})" if attribute.get("type") == "enum" else ""
    only = ""
    if engine["table"] and engine["semantic"]:
        only = " Only with table." if attribute.get("only") == "table" else " Only without table." if attribute.get("only") == "semantic" else ""
    return f"- {name}{values}: {attribute['description']}{only}"


def _modes_text(engine: dict) -> str:
    if engine["semantic"] and not engine["table"]:
        return "measure and by are names the server knows."
    if engine["table"] and not engine["semantic"]:
        return 'measure and by are SQL expressions on the table named by table="...".'
    return 'Without table, measure and by are names the server knows. With table="...", they are SQL expressions.'


def _components_reference(manifest: dict | None = None, *, capabilities: dict | None = None, setup: str | None = None, version: str | None = None, outputs: bool = True,
                          components: Any = None, define: bool = False) -> str:
    """`Engine.reference`: the reference of the tags for the prompt of a model, as `componentsReference` writes it. With `capabilities`
    (what the engine answers to `{"mode": "capabilities"}`), it leaves out what the engine refuses: with named
    measures only, no table, where, date-column, bins, sources, <tables-list> or <table-columns>. With
    `setup="sandbox"`, what a sandboxed frame refuses or ignores: sources, where, <url-state>. With
    `outputs=False`, without the output tags (<output-email>...). With `components` (the file of `bi-components manifest
    --components`, or the manifest of a bundle of your own: _components.py), the components a page defines outside the
    library too, and only the components of the library the bundle holds. With `define=True`, it ends with how a
    dashboard defines a component of its own (`define` of the manifest: DEFINE_TEXT of src/manifest.js), for a Host that
    shows such dashboards; not by default."""
    manifest = with_components(manifest if manifest is not None else _load_manifest(), components)
    engine = _accepted(capabilities, setup)
    shown = lambda item: not item.get("internal")  # noqa: E731
    tags = []
    for name, tag in manifest["tags"].items():
        if not shown(tag) or not _takes(tag, engine) or (not engine["sources"] and tag.get("kind") == "source" and not _views_taken(tag, engine)):
            continue
        if not outputs and tag.get("kind") == "output":
            continue
        attributes = {key: value for key, value in tag["attributes"].items() if shown(value) and _takes(value, engine)}
        if all(any(attribute in attributes for attribute in group) for group in tag.get("requires") or []):
            tags.append((name, {**tag, "attributes": attributes}))
    key_of = lambda name, attribute: _describe(name, attribute, engine)  # noqa: E731
    uses: dict[str, dict] = {}
    # (the attributes of the output tags are shared among them only: printed once, under Outputs)
    for _, tag in [(name, tag) for name, tag in tags if tag.get("kind") != "output"]:
        for name, attribute in tag["attributes"].items():
            key = key_of(name, attribute)
            uses[key] = {"name": name, "attribute": attribute, "count": uses.get(key, {}).get("count", 0) + 1}
    shared = [(use["name"], use["attribute"]) for use in uses.values() if use["count"] >= 3]
    shared_keys = {key_of(name, attribute) for name, attribute in shared}
    lines = [
        f"# BI Components{f' {version}' if version else ''}: tags and attributes",
        "",
        "A dashboard is HTML with these tags. Close every tag: <bar-chart ...></bar-chart>, never <bar-chart ... />.",
        f"{_modes_text(engine)} Clicking a bar, a point, a slice or a table row filters the other components: nothing to code.",
        "",
        "## Shared attributes",
        "",
        *(key_of(name, attribute) for name, attribute in shared),
        *(f"- {name}: {description}" for name, description in (manifest.get("patterns") or {}).items()),
    ]
    printed: dict[str, str] = {}
    # The line of each attribute printed, and the tag it was printed for
    described: dict[str, str] = {}
    for kind, heading in _KINDS:
        group = [(name, tag) for name, tag in tags if tag.get("kind") == kind]
        if not group:
            continue
        lines += ["", f"## {heading}"]
        if kind == "output":
            # Every output tag takes the same attributes: once, then each tag with its own
            first = group[0][1]["attributes"]
            same = [
                attribute for attribute, definition in first.items()
                if all(attribute in tag["attributes"] and key_of(attribute, tag["attributes"][attribute]) == key_of(attribute, definition) for _, tag in group)
            ]
            lines += ["", _OUTPUTS_INTRO, _SCRIPT_INTRO, "Every output tag takes:", *(key_of(attribute, first[attribute]) for attribute in same)]
            for name, tag in group:
                lines += ["", tag["example"], f"<{name}>: {tag['summary']}"]
                lines += [key_of(attribute, definition) for attribute, definition in tag["attributes"].items() if attribute not in same]
            continue
        for name, tag in group:
            own = [(attribute, definition) for attribute, definition in tag["attributes"].items() if key_of(attribute, definition) not in shared_keys]
            common = [attribute for attribute, definition in tag["attributes"].items() if key_of(attribute, definition) in shared_keys]
            example = tag["semanticExample"] if not engine["table"] and tag.get("semanticExample") else tag["example"]
            summary = f"{tag['sandboxSummary']}{_views_text(engine['views'])}" if _views_taken(tag, engine) and tag.get("sandboxSummary") else tag["summary"]
            lines += ["", example, f"<{name}>: {summary}"]
            if common:
                missing = [attribute for attribute, _ in shared if attribute not in common]
                listed = ", ".join(common)
                if missing and len(", ".join(missing)) + len("all except ") < len(listed):
                    listed = f"all except {', '.join(missing)}"
                lines.append(f"Shared attributes: {f'as <{printed[listed]}>' if listed in printed else listed}.")
                printed.setdefault(listed, name)
            # An attribute described the same way on a tag printed before: named after that tag, not printed twice
            same: dict[str, list[str]] = {}
            for attribute, definition in own:
                line = key_of(attribute, definition)
                if line in described:
                    same.setdefault(described[line], []).append(attribute)
                else:
                    described[line] = name
                    lines.append(line)
            lines += [f"- {', '.join(attributes)}: as <{other}>." for other, attributes in same.items()]
    if define:
        lines += ["", manifest.get("define") or _load_manifest()["define"]]
    return "\n".join(lines) + "\n"


def _tidy(text: str) -> str:
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _extract_html(text: Any) -> tuple[str | None, str]:
    """`(html, reply)`: the HTML block of an answer, and the text a person reads. `html` is None when there is none.
    The last ```html block; else the last unlabeled block that starts with a tag; else the whole answer when it is
    HTML. A block cut by the end of the answer is taken to the end."""
    answer = "" if text is None else str(text)
    blocks = list(_BLOCK.finditer(answer))
    is_html = [match for match in blocks if match[1].lower() == "html"]
    starts_with_tag = [match for match in blocks if not match[1] and match[2].strip().startswith("<")]
    chosen = (is_html or starts_with_tag or [None])[-1]
    if chosen is not None:
        reply = answer
        for match in reversed([match for match in blocks if match in is_html or match in starts_with_tag]):
            reply = reply[:match.start()] + reply[match.end():]
        return chosen[2].strip(), _tidy(reply)
    if answer.strip().startswith("<"):
        return answer.strip(), ""
    return None, _tidy(answer)


def _correction_message(problems: Any) -> str:
    """The message that sends the problems back: validator problems (`{"line", "message"}`) or texts (a refused
    query, a runtime error, shown by the dashboard)."""
    problems = problems if isinstance(problems, list) else [problems]
    lines = []
    for problem in problems:
        if isinstance(problem, str):
            lines.append(f"- {problem}")
        else:
            line = problem.get("line")
            where = f"line {line}: " if isinstance(line, int) and not isinstance(line, bool) else ""
            lines.append(f"- {where}{problem.get('message') or ''}")
    unique = list(dict.fromkeys(lines))[:MAX_PROBLEMS]  # each line once: two attributes can name the same unknown measure
    return "The dashboard has problems. Fix them and answer with the whole dashboard again, in one ```html block:\n" + "\n".join(unique)


@dataclass(frozen=True)
class HtmlPrompt:
    """What a model that writes a dashboard as one block of HTML in its answer, without tools, is told
    (`system()`), and how its answer is read (`extract`) and corrected (`correction`).

    - `dictionary`: the names the model may write, as text (`engine.prompt_text()`, `measures.prompt_text()`).
    - `instructions`: what it is told besides the tags and the names (`DEFAULT_INSTRUCTIONS`).
    - `reference`: the tags and attributes (`engine.reference(setup=...)`); all of them by default
      (components-reference.txt).
    Extension points: none (data); `for_engine` builds it."""

    dictionary: str = ""
    instructions: str = DEFAULT_INSTRUCTIONS
    reference: str | None = None

    @classmethod
    def for_engine(cls, engine: Any, *, setup: str | None = None, instructions: str = DEFAULT_INSTRUCTIONS, components: Any = None) -> HtmlPrompt:
        """The prompt for the dashboards of `engine` (an `Engine`): the tags it accepts (`engine.reference(setup=...)`;
        `setup="sandbox"` for a dashboard shown in a sandboxed frame) and its names (`engine.prompt_text()`).
        `components`: those the page defines outside the library (the file of `bi-components manifest --components`)."""
        return cls(dictionary=engine.prompt_text(), instructions=instructions, reference=engine.reference(setup=setup, components=components))

    def system(self) -> str:
        """The system prompt: the instructions, the reference of the tags, the data dictionary."""
        return _html_system_prompt(instructions=self.instructions, reference=self.reference, dictionary=self.dictionary)

    def extract(self, answer: Any) -> tuple[str | None, str]:
        """`(html, reply)`: the HTML block of an answer, and the text a person reads. `html` is None when there is
        none. The last ```html block; else the last unlabeled block that starts with a tag; else the whole answer
        when it is HTML. A block cut by the end of the answer is taken to the end."""
        return _extract_html(answer)

    def correction(self, problems: Any) -> str:
        """The message that sends the problems of a dashboard back to the model: those of `Artifact.validate`
        (`{"line", "message"}`), or texts (a refused query, a runtime error, shown by the dashboard)."""
        return _correction_message(problems)
