"""A stand-in for a language model, so that the example runs with no key and no network.

    def toy_model(*, system, messages) -> str

It has the shape `Conversation` expects of any model: the system prompt and the messages in, a text out. It reads
the data dictionary at the end of the system prompt, as a model does, and writes a small dashboard from the words
of the question: a key figure per measure it recognises, a chart by the dimension it recognises, or by month.

Like a real model, it makes a mistake that the validator catches: a word the person used for a measure ("turnover",
"sales") is written as it is. The correction message says `Did you mean "revenue"?`, and its next answer fixes it.
Replace it with your own model: see the README.
"""

from __future__ import annotations

import re

_LINE = re.compile(r"^- (\w+)(?::\s*([^,.]*))?.*?(?:Also: ([^.]*)\.)?$")
_FIX = re.compile(r'"([\w]+)" is not an? (?:measure|dimension)[^"]*Did you mean "(\w+)"\?')
_BLOCK = re.compile(r"```html\n([\s\S]*?)```")


def _dictionary(system: str) -> dict[str, dict[str, list[str]]]:
    """{"Measures": {name: [words]}, "Dimensions": {...}} from the "## Data dictionary" section of the prompt.
    The words of a name: itself, its label, then its synonyms."""
    found: dict[str, dict[str, list[str]]] = {"Measures": {}, "Dimensions": {}}
    section = None
    for line in system.split("## Data dictionary", 1)[-1].splitlines():
        if line.rstrip(":") in found:
            section = line.rstrip(":")
        elif not line.strip():
            section = None
        elif section and (match := _LINE.match(line.strip())):
            name, label, synonyms = match.groups()
            words = [name, name.replace("_", " ")]
            words += [label.strip().lower()] if label else []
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


def _fix(html: str, report: str) -> str:
    for wrong, right in _FIX.findall(report):
        html = html.replace(f'"{wrong}"', f'"{right}"').replace(f'"{wrong},', f'"{right},').replace(f',{wrong}"', f',{right}"')
    return html


def toy_model(*, system: str, messages: list[dict]) -> str:
    question = messages[-1]["content"]
    if question.startswith("The dashboard has problems") and len(messages) >= 2:
        previous = _BLOCK.search(messages[-2]["content"])
        if not previous:
            return "I could not fix it."
        # The same reply, the dashboard fixed: the person never saw the first version
        reply = messages[-2]["content"][:previous.start()].strip()
        return f"{reply}\n\n```html\n{_fix(previous[1].strip(), question)}\n```"

    names = _dictionary(system)
    measures = _mentioned(question, names["Measures"]) or [(next(iter(names["Measures"]), "revenue"),) * 2]
    dimensions = _mentioned(question, names["Dimensions"])
    # The mistake of a model: a synonym the person used, written in place of the name of the dictionary
    synonyms = {name: words[3:] if len(words) > 3 else [] for name, words in names["Measures"].items()}
    written = [word if word in synonyms.get(name, []) and " " not in word else name for name, word in measures]
    compare = ' compare="year"' if re.search(r"last year|year before|previous year|compared", question, re.IGNORECASE) else ""
    cards = "\n".join(f'  <div class="card"><score-card measure="{name}"{compare}></score-card></div>' for name in written[:3])
    if dimensions:
        title = f"{written[0].replace('_', ' ').capitalize()} by {dimensions[0][0]}"
        chart = f'<bar-chart measure="{written[0]}" by="{dimensions[0][0]}" sort-by="{written[0]}" height="320px"></bar-chart>'
    else:
        title = f"{written[0].replace('_', ' ').capitalize()} by month"
        chart = f'<line-chart measure="{written[0]}" time="month"{compare} height="320px"></line-chart>'
    html = f"""<div class="toolbar"><period-filter presets="all,90d,365d,ytd"></period-filter></div>
<div class="grid cards">
{cards}
</div>
<div class="card wide">
  <h2>{title}</h2>
  {chart}
</div>"""
    return f"Here is {title.lower()}. Click a bar or a point to filter the figures.\n\n```html\n{html}\n```"
