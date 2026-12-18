"""A stand-in for a language model, so that the example runs with no key and no network.

    def toy_model(*, system, messages, tools) -> {"text": ..., "tool_calls": [...]}

It has the shape the loop of the example server expects of any model (`BIC_MODEL`, docs/examples/server/agent.py):
the system prompt, the conversation and the tools of the MCP server in, a text and the calls of tools out. Like a
model, it calls the tools in turn and reads what they answer:

1. `describe_data`, once per conversation: it reads the measures and dimensions there (their names, labels and
   synonyms);
2. `query_data`, with the measures and the dimension it recognises in the words of the question (by month without
   one). Like a real model, it makes a mistake: a word the person used for a measure ("turnover", "sales") is sent
   as it is. query_data refuses it ("Unknown measures: turnover"); it reads the refusal, finds the name of that word
   in what describe_data answered, and asks again;
3. `show_dashboard`, with tags that cite the result (`table="q_..."`): frozen figures, in a frame of their own;
4. a text, with the figures of the extract.

When the question asks for a dashboard to explore ("dashboard", "explore", "filter", "save"), it writes a live one
instead, after reading the tags with `bi_components_reference`, and keeps it with `save_artifact`: named measures,
a period, a filter. Replace it with your own model: see
the README.
"""

from __future__ import annotations

import json
import re

_LINE = re.compile(r"^- (\w+): ([^,.]+)[,.].*?(?:Also: ([^.]*)\.)?$")
_RESULT = re.compile(r'"id": "(q_[0-9a-f]{8})"')
_UNKNOWN = re.compile(r"Unknown (?:measures?|dimensions?): ([\w, ]+)")
_VERSION = re.compile(r"(https://cdn\.jsdelivr\.net/npm/bi-components@[\w.-]+/dist/bi-components\.js)")
LIVE = re.compile(r"\b(dashboard|explore|filters?|save)\b", re.IGNORECASE)


def _call(name: str, number: int, **arguments) -> dict:
    return {"id": f"toy_{number}", "name": name, "arguments": arguments}


def _names(data: str) -> dict[str, dict[str, list[str]]]:
    """{"Measures": {name: [words]}, "Dimensions": {...}} from what describe_data answered: a name, its label, then its
    synonyms."""
    found: dict[str, dict[str, list[str]]] = {"Measures": {}, "Dimensions": {}}
    section = None
    for line in data.splitlines():
        if line.rstrip(":") in found:
            section = line.rstrip(":")
        elif not line.strip():
            section = None
        elif section and (match := _LINE.match(line.strip())):
            name, label, synonyms = match.groups()
            words = [name, name.replace("_", " "), label.strip().lower()]
            words += [word.strip().replace("_", " ") for word in (synonyms or "").split(",") if word.strip()]
            found[section][name] = words
    return found


def _mentioned(question: str, names: dict[str, list[str]]) -> list[tuple[str, str]]:
    """(name, the word the person used), in the order of the question."""
    text = question.lower()
    hits = []
    for name, words in names.items():
        for word in sorted(words, key=len, reverse=True):
            position = re.search(rf"\b{re.escape(word.lower())}\b", text)
            if position:
                hits.append((position.start(), name, word))
                break
    return [(name, word) for _, name, word in sorted(hits)]


def _figure(name: str, value: float) -> str:
    if name.endswith("rate"):
        return f"{value:.1%}"
    return f"{value:,.0f}" if name in ("orders", "units") else f"€{value:,.0f}"


def toy_model(*, system: str, messages: list[dict], tools: list[dict]) -> dict:  # noqa: ARG001 - the signature of a model
    asked = max(index for index, message in enumerate(messages) if message["role"] == "user")
    question = messages[asked]["content"]
    turn = messages[asked + 1:]   # what the tools answered since the question
    calls = len(messages)   # the number of the next call: unique in the conversation
    def read(tool: str) -> list[str]:
        return [message["content"] for message in messages if message["role"] == "tool" and message["name"] == tool and not message["is_error"]]
    described = read("describe_data")
    if not described:
        return {"text": "", "tool_calls": [_call("describe_data", calls)]}
    names = _names(described[-1])
    measures = _mentioned(question, names["Measures"]) or [(next(iter(names["Measures"]), "revenue"),) * 2]
    dimension = next(iter(_mentioned(question, names["Dimensions"])), (None, None))[0]
    results = [message for message in turn if message["role"] == "tool"]
    last = results[-1] if results else None

    if LIVE.search(question):
        references = read("bi_components_reference")
        if not references:
            return {"text": "", "tool_calls": [_call("bi_components_reference", calls)]}
        return _live(question, measures, dimension, references[-1], last, calls)

    # The mistake of a model: a word the person used, sent in place of the name describe_data gives
    written = [word if word not in (name, name.replace("_", " ")) and " " not in word else name for name, word in measures[:3]]
    if last is None or last["name"] == "describe_data":
        return {"text": "", "tool_calls": [_call("query_data", calls, **_query(written, dimension))]}
    if last["name"] == "query_data" and last["is_error"]:
        # It reads the refusal: each unknown word is a synonym of a name describe_data gives
        unknown = {word.strip() for found in _UNKNOWN.findall(last["content"]) for word in found.split(",")}
        fixed = [name if word in unknown else word for (name, _), word in zip(measures, written)]
        if fixed == written:
            return {"text": "I could not read these figures: " + last["content"][:300]}
        return {"text": "", "tool_calls": [_call("query_data", calls, **_query(fixed, dimension))]}
    if last["name"] == "query_data":
        extract = json.loads(last["content"].split("\n", 1)[0])
        first = [column["name"] for column in extract["columns"] if column["type"] == "number"]
        by = [column["name"] for column in extract["columns"] if column["type"] != "number"]
        title = f"{first[0].replace('_', ' ').capitalize()} by {by[0] if by and by[0] != 'date' else 'month'}"
        html = _frozen(extract["id"], first, by, title)
        return {"text": "", "tool_calls": [_call("show_dashboard", calls, html=html, title=title)]}
    if last["name"] == "show_dashboard" and not last["is_error"]:
        extract = json.loads(next(message["content"] for message in reversed(results) if message["name"] == "query_data" and not message["is_error"]).split("\n", 1)[0])
        figures = extract.get("totals") or (extract["rows"][0] if extract["rows"] else {})
        said = ", ".join(f"{name.replace('_', ' ')} {_figure(name, value)}" for name, value in figures.items() if isinstance(value, (int, float)))
        return {"text": f"Over the whole data, {said}. The chart shows them {'by ' + dimension if dimension else 'by month'}."}
    return {"text": "I could not draw these figures: " + (last["content"][:300] if last else "")}


def _query(measures: list[str], dimension: str | None) -> dict:
    return {"measures": measures, "by": [dimension], "sort": f"{measures[0]} desc"} if dimension else {"measures": measures, "time": "month"}


def _frozen(result: str, measures: list[str], by: list[str], title: str) -> str:
    """Tags that cite the result: a key figure per measure, then a chart of the first."""
    if by == ["date"]:
        return f'<line-chart table="{result}" by="date" measure="{measures[0]}" title="{title}" height="260px"></line-chart>'
    chart = f'<bar-chart table="{result}" by="{by[0]}" measure="{measures[0]}" title="{title}" height="260px"></bar-chart>'
    table = f'<data-table table="{result}" by="{by[0]}" measure="{", ".join(measures)}"></data-table>' if len(measures) > 1 else ""
    return "\n".join(part for part in (chart, table) if part)


def _live(question: str, measures: list[tuple[str, str]], dimension: str | None, reference: str, last: dict | None, calls: int) -> dict:
    """A live dashboard, saved with save_artifact: named measures, a period and a filter, which ask the engine with
    the rights of whoever looks at it."""
    if last is not None and last["name"] == "save_artifact":
        if last["is_error"]:
            return {"text": "I could not save the dashboard: " + last["content"][:300]}
        return {"text": "The dashboard is saved, and open in the panel; its card stays in the conversation. Its figures are asked each time it is shown, "
                        "with the rights of the person looking, and its filters work."}
    script = _VERSION.search(reference)
    names = [name for name, _ in measures[:3]]
    by = dimension or "country"
    other = "channel" if by != "channel" else "country"
    compare = ' compare="year"' if re.search(r"last year|year before|previous year|compared", question, re.IGNORECASE) else ""
    html = "\n".join([
        *([f'<script src="{script[1]}" defer></script>'] if script else []),
        f"<h1>{names[0].replace('_', ' ').capitalize()} by {by}</h1>",
        '<period-filter presets="all,30d,90d,365d,ytd"></period-filter>',
        f'<value-filter dimension="{other}" type="segmented" label="{other.capitalize()}"></value-filter>',
        *(f'<score-card measure="{name}"{compare}></score-card>' for name in names),
        "<bi-row>",
        f'  <bar-chart measure="{names[0]}" by="{by}" sort-by="{names[0]}" height="280px"></bar-chart>',
        f'  <line-chart measure="{names[0]}" time="month"{compare} height="280px"></line-chart>',
        "</bi-row>",
    ])
    return {"text": "", "tool_calls": [_call("save_artifact", calls, title=f"{names[0].replace('_', ' ').capitalize()} by {by}", html=html)]}
