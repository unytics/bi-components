"""The conversation loop: a question, a model, a dashboard that passes the validator.

    from bi_components import Conversation, load_measures

    def model(system, messages):          # yours: any provider, any SDK
        return client.complete(system=system, messages=messages).text

    conversation = Conversation(model, measures=load_measures("measures.yaml"))
    answer = conversation.ask("Revenue by country, compared with last year")
    if answer["ok"]:
        show(answer["html"])

`ask` sends the system prompt and the conversation to `model`, takes the HTML block of its answer, checks it with
the validator, and gives the problems back to the model, at most `max_corrections` times. It returns the last
dashboard, the problems seen on the way, and the history for the next question.

No provider is built in: `model(system=..., messages=[{"role": "user" | "assistant", "content": text}])` is your
function, and returns the text of the model. A port of `src/conversation.js`: the cases of
tests/fixtures/conversation.json run in both languages. The default validator is `validate_dashboard`
(`bi_components.validate`, in Python): the rules of the JavaScript one, and the checks of the engine on the
queries of the dashboard. `validate=` takes another.
"""

from __future__ import annotations

import logging
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .measures import Model, load_measures, measures_text
from .validate import built_file, load_manifest, validate_dashboard

__all__ = [
    "Conversation", "system_prompt", "components_reference", "dictionary_text", "extract_html", "correction_message",
    "DEFAULT_INSTRUCTIONS", "MODEL_WARNINGS",
]

log = logging.getLogger("bi_components")

# What a model is told besides the tags and the names. The same text as in src/conversation.js.
DEFAULT_INSTRUCTIONS = """You build dashboards with BI Components for people who do not code.

Answer with one or two plain sentences, then ONE block of HTML in ```html fences. No explanation of the code.

- The HTML is a fragment: no <html>, <head> or <body>. It runs in a sandboxed frame that loads nothing: no external script, style, image or font.
- Use only the names of the data dictionary below. Any other measure or dimension is refused.
- Keep each chart to one or two measures.
- When asked to change the dashboard, answer with the whole dashboard again."""

# The warnings that are mistakes when a model writes the page: it has no elements or attributes of its own
MODEL_WARNINGS = ("unknown-tag", "unknown-attribute")
MAX_PROBLEMS = 20
NO_HTML = {"code": "no-html", "line": None, "message": "The answer has no HTML block."}
_BLOCK = re.compile(r"```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:```|\Z)")


def _names(values: Any) -> list[str]:
    return [name for name in values if isinstance(name, str)] if isinstance(values, list) else []


def dictionary_text(*, measures: Any = None, capabilities: dict | None = None, dictionary: dict | None = None) -> str:
    """The data dictionary as text, from a file of measures (a `Model`, its JSON, or a path), the capabilities of
    an engine, or a dictionary of names `{"metrics", "dimensions", "attributes", "synonyms"}`."""
    if measures:
        return _model(measures).prompt_text()
    if capabilities:
        found = capabilities.get("dictionary") if isinstance(capabilities.get("dictionary"), dict) else {}
        return measures_text({
            "measures": [item for item in found.get("measures") or [] if isinstance(item, dict)],
            "dimensions": [item for item in found.get("dimensions") or [] if isinstance(item, dict)],
            "params": capabilities.get("params") if isinstance(capabilities.get("params"), dict) else {},
        })
    if dictionary:
        synonyms = dictionary.get("synonyms") if isinstance(dictionary.get("synonyms"), dict) else {}

        def item(name: str) -> dict:
            words = [word for word, target in synonyms.items() if target == name]
            return {"name": name, "synonyms": words} if words else {"name": name}

        return measures_text({
            "measures": [item(name) for name in _names(dictionary.get("metrics"))],
            "dimensions": [item(name) for name in _names(dictionary.get("dimensions")) + _names(dictionary.get("attributes"))],
        })
    return ""


def system_prompt(*, instructions: str = DEFAULT_INSTRUCTIONS, reference: str | None = None, dictionary: str = "") -> str:
    """The system prompt: the instructions, the reference of the tags (`components-reference.txt`), the dictionary."""
    if reference is None:
        reference = built_file("components-reference.txt").read_text(encoding="utf-8")
    dictionary = dictionary.strip() or "No dictionary was given."
    return "\n\n".join([instructions.strip(), reference.strip(), f"## Data dictionary\n\n{dictionary}"])


# The reference of the tags for a model: a port of componentsReference (src/manifest.js), for the capabilities of an
# engine. Without them, it is `components-reference.txt`. python/tests/test_conversation.py compares the two.
_KINDS = (("chart", "Charts"), ("value", "Key figures"), ("table", "Tables"), ("filter", "Filters"), ("layout", "Layout"), ("source", "Data sources"), ("explore", "Explore a table"))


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


def components_reference(manifest: dict | None = None, *, capabilities: dict | None = None, setup: str | None = None, version: str | None = None) -> str:
    """The reference of the tags for the prompt of a model, as `componentsReference` writes it. With `capabilities`
    (what the engine answers to `{"mode": "capabilities"}`), it leaves out what the engine refuses: with named
    measures only, no table, where, date-column, bins, sources, <tables-list> or <table-columns>. With
    `setup="sandbox"`, what a sandboxed frame refuses or ignores: sources, where, <url-state>."""
    manifest = manifest if manifest is not None else load_manifest()
    engine = _accepted(capabilities, setup)
    shown = lambda item: not item.get("internal")  # noqa: E731
    tags = []
    for name, tag in manifest["tags"].items():
        if not shown(tag) or not _takes(tag, engine) or (not engine["sources"] and tag.get("kind") == "source" and not _views_taken(tag, engine)):
            continue
        attributes = {key: value for key, value in tag["attributes"].items() if shown(value) and _takes(value, engine)}
        if all(any(attribute in attributes for attribute in group) for group in tag.get("requires") or []):
            tags.append((name, {**tag, "attributes": attributes}))
    key_of = lambda name, attribute: _describe(name, attribute, engine)  # noqa: E731
    uses: dict[str, dict] = {}
    for _, tag in tags:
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
    for kind, heading in _KINDS:
        group = [(name, tag) for name, tag in tags if tag.get("kind") == kind]
        if not group:
            continue
        lines += ["", f"## {heading}"]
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
            lines += [key_of(attribute, definition) for attribute, definition in own]
    return "\n".join(lines) + "\n"


def _tidy(text: str) -> str:
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def extract_html(text: Any) -> tuple[str | None, str]:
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


def correction_message(problems: Any) -> str:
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


def _model(measures: Any) -> Model:
    return measures if isinstance(measures, Model) else load_measures(measures if isinstance(measures, (dict, str, Path)) else str(measures))


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Conversation:
    """A conversation with a model that writes dashboards.

    - `model(system=..., messages=...)`: your function. Returns the text of the model.
    - `measures` (a `Model`, the JSON of a file, or its path) | `capabilities` | `dictionary`: the names the model
      may use, for the prompt and the validator. With `capabilities`, the reference in the prompt leaves out what
      the engine refuses (`components_reference`).
    - `instructions`: replace `DEFAULT_INSTRUCTIONS`; `system`: replace the whole system prompt.
    - `setup`: what the validator checks ("sandbox" by default: the dashboard runs in a sandboxed frame). The
      reference in the prompt leaves out what that frame refuses or ignores.
    - `max_corrections`: how many times the problems go back to the model (2).
    - `strict_warnings`: the warnings treated as problems (`MODEL_WARNINGS`).
    - `validate(html)`: another validator, returning `{"errors": [...], "warnings": [...]}`.
    - `on_event(event)`: the events of the loop: `question`, `validation`, `correction`, `answer`, `model_error`.
    - `id`: names the conversation in the events; each answer is `f"{id}-{turn}"`.
    - `history`: a stored conversation to go on from.
    - `views`: a `ViewRegistry` (`bi_components.views`): the model may write `<source-view>`. The reference tells it
      how, the validator checks each view as the server will run it, and each answer gives `views`, the token of
      its views for the queries of that dashboard (None without views).
    """

    def __init__(
        self,
        model: Callable[..., str],
        *,
        measures: Any = None,
        capabilities: dict | None = None,
        dictionary: dict | None = None,
        instructions: str | None = None,
        system: str | None = None,
        setup: str = "sandbox",
        max_corrections: int = 2,
        strict_warnings: tuple[str, ...] | list[str] = MODEL_WARNINGS,
        validate: Callable[[str], dict] | None = None,
        on_event: Callable[[dict], Any] | None = None,
        id: str | None = None,  # noqa: A002 - the name of the JavaScript option
        history: list[dict] | None = None,
        views: Any = None,
    ) -> None:
        if not callable(model):
            raise TypeError("Conversation needs model(system=..., messages=...), your function that calls a model and returns its text")
        if type(max_corrections) is not int or max_corrections < 0:
            raise TypeError("max_corrections is a whole number, 0 or more")
        model_of_measures = _model(measures) if measures else None
        if views is not None:
            # The engine takes views: its capabilities say so, for the reference and the validator
            own = dict(capabilities if capabilities is not None else model_of_measures.capabilities() if model_of_measures else {"contract": "1", "modes": []})
            own["modes"] = list(dict.fromkeys([*own.get("modes", []), "table"]))
            own.setdefault("tables", {})
            capabilities = {**own, "views": views.capabilities}
        self.views = views
        self.model = model
        self.system = system if system is not None else system_prompt(
            instructions=DEFAULT_INSTRUCTIONS if instructions is None else instructions,
            # Without what the engine and the frame refuse
            reference=components_reference(capabilities=capabilities, setup=setup),
            dictionary=dictionary_text(measures=model_of_measures, capabilities=capabilities, dictionary=dictionary),
        )
        # With a file of measures, the validator also checks each query as its engine would (`DuckDBEngine.check`)
        self._validate = validate or (lambda html: validate_dashboard(
            html, setup=setup, measures=model_of_measures, dictionary=None if model_of_measures else dictionary, capabilities=capabilities, views=views,
        ))
        self.max_corrections = max_corrections
        self.strict_warnings = set(strict_warnings)
        self.on_event = on_event
        self.id = id or uuid.uuid4().hex[:12]
        self.history: list[dict] = list(history or [])

    def _emit(self, dashboard: str, type_: str, **fields: Any) -> None:
        if self.on_event is None:
            return
        try:
            self.on_event({"type": type_, "time": _now(), "dashboard": dashboard, **fields})
        except Exception:  # noqa: BLE001 - logging must never break the conversation
            log.exception("on_event failed")

    def ask(self, question: str, history: list[dict] | None = None) -> dict[str, Any]:
        """Asks the model, checks its dashboard, sends the problems back. Returns:

        `{"id", "ok", "html", "reply", "problems", "warnings", "corrections", "attempts", "history", "views"}`: `ok` when
        the last dashboard has no problem; `views` the token of its `<source-view>` (with `views=`, when `ok`); `html` None when the model wrote none; `history` the conversation with this
        question and the last answer (not the corrections), for the next question. The error of `model` is raised."""
        started = time.perf_counter()
        before = list(self.history if history is None else history)
        turn = sum(1 for message in before if isinstance(message, dict) and message.get("role") == "user") + 1
        answer_id = f"{self.id}-{turn}"
        asked = {"role": "user", "content": str(question)}
        self._emit(answer_id, "question", question=asked["content"], turn=turn)

        messages = [*before, asked]
        attempts: list[dict] = []
        model_ms = 0
        for attempt in range(self.max_corrections + 1):
            call = time.perf_counter()
            try:
                text = self.model(system=self.system, messages=messages)
            except Exception as error:
                self._emit(answer_id, "model_error", attempt=attempt, message=str(error)[:500])
                raise
            model_ms += round((time.perf_counter() - call) * 1000)
            if not isinstance(text, str):
                raise TypeError(f"model must return the text of the model, not {type(text).__name__}")
            html, reply = extract_html(text)
            problems, warnings = [dict(NO_HTML)], []
            if html is not None:
                result = self._validate(html)
                found = result.get("warnings") or []
                problems = [*(result.get("errors") or []), *(warning for warning in found if warning.get("code") in self.strict_warnings)]
                warnings = [warning for warning in found if warning.get("code") not in self.strict_warnings]
            attempts.append({"text": text, "html": html, "reply": reply, "problems": problems, "warnings": warnings})
            self._emit(answer_id, "validation", attempt=attempt, ok=not problems, errors=[problem["message"] for problem in problems])
            if not problems or attempt == self.max_corrections:
                break
            self._emit(answer_id, "correction", attempt=attempt + 1, reason="no-html" if html is None else "validation", errors=[problem["message"] for problem in problems])
            messages = [*messages, {"role": "assistant", "content": text}, {"role": "user", "content": correction_message(problems)}]

        last = attempts[-1]
        answer = {
            "id": answer_id,
            "ok": not last["problems"],
            "html": last["html"],
            "reply": last["reply"],
            "problems": last["problems"],
            "warnings": last["warnings"],
            "corrections": len(attempts) - 1,
            "attempts": attempts,
            # Only the question and the last answer: the corrections cost tokens and teach nothing to the next turn
            "history": [*before, asked, {"role": "assistant", "content": last["text"]}],
            "views": None,
        }
        if answer["ok"] and self.views is not None and last["html"]:
            from .views import extract_views
            found = extract_views(last["html"])[1]
            answer["views"] = self.views.register(found) if found else None
        self.history = answer["history"]
        self._emit(
            answer_id, "answer", question=asked["content"], ok=answer["ok"], corrections=answer["corrections"], html=answer["html"],
            duration_ms=round((time.perf_counter() - started) * 1000), model_ms=model_ms,
        )
        return answer
