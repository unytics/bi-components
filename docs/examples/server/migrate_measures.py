"""Rewrites one stored artifact written before 1.18.0, where a query named its measures `metrics`, into the
format of 1.18.0, where it names them `measures`. BI Components reads no `metrics` any more (no alias): a query
that still says it is refused, and the tag metrics-explorer is left as an unknown element.

    python docs/examples/server/migrate_measures.py dashboard.html -o dashboard.html.new
    python docs/examples/server/migrate_measures.py conversation.json -o conversation.json.new
    python docs/examples/server/migrate_measures.py answers.json --html dashboard.html -o answers.json.new

It reads one file and writes the result elsewhere (stdout without `-o`), never in place: read the diff, then
replace the file yourself. Run twice, it changes nothing the second time. The server never runs it.

What it rewrites (the stores of this server and of a host like it):

- The HTML of an artifact (a version of `ArtifactStore`, the `html` of a Datastore entity `Version`): the tag
  metrics-explorer (now measures-explorer), the key `metrics` of the queries a script of the page sends
  (`dashboard.query({ metrics: [...] })`, JSON `"metrics": [...]`), the options `valuesMetric` / `values_metric`.
  A script that reads `spec.metrics` itself is not rewritten: look for `.metrics` in what it prints.
- A JSON document (a conversation, its tool calls and results, an event of the components, a ResultStore entry,
  a Datastore entity whose `body` or `metadata` is JSON text): the key `metrics` of every object that is a query
  (it has `mode`, or only keys of a query) or a dictionary of names (`dimensions`, `attributes`, `synonyms`), and
  the texts in it as above. Objects of other APIs that name their own `metrics` (the dbt Semantic Layer) are kept.
- An answers file of a render (`{"version", "contract", "answers": {key: answer}}`): its keys are hashes of the
  queries, so they change with the name of the key. Give the HTML of its dashboard (`--html`): the queries of
  its plan, on the day of the file (`as_of`), say which old key is which new one. A key that no query of the plan
  has is kept as it is, and reported on stderr. Computing the answers again (`plan.answers(engine, rights=...)`)
  gives the same file.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

OLD = "metrics"
NEW = "measures"

# The keys of a query (semantic or table, the simple queries of the layer of the engines, a named query) and of a
# dictionary of names: an object whose keys are all among them names its measures `metrics`.
QUERY_KEYS = {
    "mode", "table", "dimensions", "attributes", "breakdown", "breakdown_limit", "date_granularity", "date_range",
    "date_column", "filters", "where", "normalized", "period_comparison_method", "sort_by", "sort_ascending",
    "limit", "bins", "params", "options", "view", "named", "role", "order", "dateRange", "compare",
}
DICTIONARY_KEYS = {"dimensions", "attributes", "synonyms"}
RENAMED_KEYS = {"valuesMetric": "valuesMeasure", "values_metric": "values_measure"}

TEXT_RULES = [
    # <metrics-explorer ...></metrics-explorer>, and the same name in a selector of a script or a style
    (re.compile(r"(?<![\w-])metrics-explorer(?![\w-])"), "measures-explorer"),
    # "metrics": [...] in JSON, escaped or not (JSON in a string of a script)
    (re.compile(r'(\\?["\'])metrics(\1\s*:)'), r"\1measures\2"),
    # { metrics: [...] } and , metrics: in an object of a script
    (re.compile(r"([{,]\s*)metrics(\s*:)"), r"\1measures\2"),
    (re.compile(r"\bvaluesMetric\b"), "valuesMeasure"),
    (re.compile(r"\bvalues_metric\b"), "values_measure"),
]


def migrate_text(text: str) -> str:
    """The HTML of an artifact, a script, a prompt: the tag, the keys of the queries, the options."""
    for pattern, replacement in TEXT_RULES:
        text = pattern.sub(replacement, text)
    return text


def _is_query_like(value: dict) -> bool:
    """A query or a dictionary: its `metrics` is a list of names, and its other keys are those of a query."""
    names = value.get(OLD)
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        return False
    return "mode" in value or set(value) - {OLD} <= QUERY_KEYS | DICTIONARY_KEYS


def migrate_json(value: Any) -> Any:
    """A JSON value, as Python objects: a new value, the queries and dictionaries in it with `measures`."""
    if isinstance(value, dict):
        rename = OLD in value and NEW not in value and _is_query_like(value)
        out = {}
        for key, item in value.items():
            name = NEW if rename and key == OLD else RENAMED_KEYS.get(key, key)
            out[name] = migrate_json(item)
        return out
    if isinstance(value, list):
        return [migrate_json(item) for item in value]
    if isinstance(value, str):
        return _migrate_string(value)
    return value


def _migrate_string(text: str) -> str:
    """A text of a JSON document: JSON text (a Datastore `body`, the arguments of a tool call) is read and written
    again, anything else is a text (HTML, a script, a prompt)."""
    stripped = text.strip()
    if stripped[:1] in ("{", "[") and OLD in text:
        try:
            parsed = json.loads(text)
        except ValueError:
            return migrate_text(text)
        return json.dumps(migrate_json(parsed), ensure_ascii=False)
    return migrate_text(text)


def _indent(text: str) -> int | None:
    """The indentation of a JSON file: none, or the one of its second line."""
    lines = text.splitlines()
    return (len(lines[1]) - len(lines[1].lstrip(" ")) or None) if len(lines) > 1 else None


def _dump(value: Any, like: str) -> str:
    """JSON written as the file it replaces was: its indentation, its last newline."""
    return json.dumps(value, ensure_ascii=False, indent=_indent(like)) + ("\n" if like.endswith("\n") else "")


def migrate_document(text: str) -> str:
    """A JSON file, written back with the indentation it had."""
    return _dump(migrate_json(json.loads(text)), text)


def _old_spec(spec: dict) -> dict:
    """A query of 1.18.0 as it was written before: its key `metrics`."""
    return {OLD if key == NEW else key: value for key, value in spec.items()}


def rekey_answers(document: dict, html: str) -> tuple[dict, list[str]]:
    """An answers file with the keys of 1.18.0, from the HTML of its dashboard. Returns the file and the keys no
    query of the plan has (kept as they are)."""
    # The key of a query, as the plan computes it: private to the package, used here once
    from bi_components import Artifact
    from bi_components.outputs._key import query_key

    plan = Artifact(html=migrate_text(html)).plan(today=document.get("as_of"), timezone=document.get("timezone") or "UTC")
    renamed = {query_key(_old_spec(query.spec)): query.key for query in plan.queries}
    answers = {}
    unknown = []
    for key, answer in (document.get("answers") or {}).items():
        if key in renamed:
            answers[renamed[key]] = answer
        else:
            answers[key] = answer
            if key not in renamed.values():
                unknown.append(key)
    return {**document, "answers": answers}, unknown


def migrate_file(path: Path, html: Path | None = None) -> tuple[str, list[str]]:
    """The new text of one stored file, and what could not be migrated."""
    text = path.read_text(encoding="utf-8")
    if path.suffix.lower() != ".json":
        return migrate_text(text), []
    document = json.loads(text)
    if isinstance(document, dict) and isinstance(document.get("answers"), dict) and "contract" in document:
        if html is None:
            raise SystemExit(f"{path} is an answers file: its keys are hashes of the queries. Give the HTML of its dashboard: --html")
        rekeyed, unknown = rekey_answers(document, html.read_text(encoding="utf-8"))
        return _dump(migrate_json(rekeyed), text), unknown
    return migrate_document(text), []


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="metrics -> measures, in one stored artifact (HTML or JSON)")
    parser.add_argument("file", type=Path)
    parser.add_argument("--html", type=Path, help="the HTML of the dashboard of an answers file")
    parser.add_argument("-o", "--output", type=Path, help="where to write the result (stdout without it)")
    arguments = parser.parse_args(argv)
    if arguments.output is not None and arguments.output.resolve() == arguments.file.resolve():
        raise SystemExit("Write the result elsewhere, read the diff, then replace the file")
    text, unknown = migrate_file(arguments.file, arguments.html)
    for key in unknown:
        print(f"{arguments.file}: no query of the plan has the key {key}: kept as it is", file=sys.stderr)
    if arguments.output is None:
        sys.stdout.write(text)
    else:
        arguments.output.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
