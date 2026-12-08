"""Logged events -> evaluation cases: one JSON file per question asked, with what the right dashboard asked.

    BIC_EVENTS_FILE=events.jsonl streamlit run docs/examples/streamlit-basic/app.py
    python docs/examples/streamlit-basic/events_to_cases.py events.jsonl cases/ --names names.txt

It reads the events of `app.py` (one JSON object per line, see the guide "Observability"): the `dashboard` event
the application writes for its fixed dashboard, and the `answer` events of its conversation (the question, the
dictionary), with the `query` events of the same session and dashboard.
For each question it writes:

    {
      "question": "How is revenue doing in <name> since <date> compared with last year?",
      "dictionary": {"metrics": [...], "dimensions": [...]},
      "expected": {"measures": ["revenue"], "dimensions": ["country"], "compare": "yoy", "period": {...}}
    }

The question is anonymised first (`anonymise`): e-mail addresses, codes such as store codes, amounts and dates,
and every name listed with `--names` (one per line: people, stores, customers), are replaced by a placeholder.
Read each case before you keep it: a rule never catches every name.

A dashboard with a refused query, or with a runtime error, makes no case: it is not a right answer. Review it,
correct it, and add it by hand. No dependency.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

# How `correction_message` of the package starts: a question that only sends errors back
CORRECTION = "The dashboard has problems."

# What is replaced in a question, in this order. A placeholder says what was there, so the case still reads.
PATTERNS = [
    ("<email>", re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")),
    ("<date>", re.compile(r"\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}/\d{1,2}/\d{2,4}\b")),
    # A code: letters and digits together (M001, FR-0042, 75012A), never a plain word or a plain year
    ("<code>", re.compile(r"\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b")),
    # An amount: a number with a currency, or with decimals or thousands separators
    ("<amount>", re.compile(r"[$€£]\s?\d+(?:[ ,.]\d+)*|\b\d+(?:[ ,.]\d+)*\s?(?:€|EUR\b|USD\b|\$|£|[kKM]€)|\b\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d+)?\b|\b\d+[.,]\d+\b")),
]


def anonymise(question: str, names: list[str] = ()) -> str:
    """The question without what could name someone or something: listed names, e-mails, dates, codes, amounts."""
    text = str(question)
    # Longest first: "Lyon Part-Dieu" before "Lyon"
    for name in sorted({name.strip() for name in names if name.strip()}, key=len, reverse=True):
        text = re.sub(rf"(?<!\w){re.escape(name)}(?!\w)", "<name>", text, flags=re.IGNORECASE)
    for placeholder, pattern in PATTERNS:
        text = pattern.sub(placeholder, text)
    return text


def _ordered(values) -> list:
    """Each value once, in the order first seen."""
    return list(dict.fromkeys(values))


def expected(queries: list[dict]) -> dict:
    """What the dashboard asked, as a right answer must ask it too: the measures, the dimensions (by, breakdown,
    rows of a table), the comparison and the period. The values of a filter (no measure) are left out."""
    queries = [query for query in queries if query.get("measures")]
    compares = _ordered(query["compare"] for query in queries if query.get("compare"))
    ranges = Counter(tuple(query["date_range"]) for query in queries if query.get("date_range"))
    granularities = _ordered(query["granularity"] for query in queries if query.get("granularity"))
    period = {}
    if ranges:
        period["date_range"] = list(ranges.most_common(1)[0][0])
    if granularities:
        period["granularity"] = granularities[0] if len(granularities) == 1 else granularities
    return {
        "measures": _ordered(measure for query in queries for measure in query["measures"]),
        "dimensions": _ordered(dimension for query in queries for dimension in query.get("dimensions") or []),
        "compare": None if not compares else compares[0] if len(compares) == 1 else compares,
        "period": period or None,
    }


def read_events(lines) -> list[dict]:
    events = []
    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue  # another line of the log
        if isinstance(event, dict) and isinstance(event.get("type"), str):
            events.append(event)
    return events


def is_question(event: dict) -> bool:
    if event["type"] == "dashboard":
        return bool(event.get("question"))
    return (
        event["type"] == "answer" and event.get("ok") is True and isinstance(event.get("question"), str)
        and not event["question"].startswith(CORRECTION)
    )


def cases(events: list[dict], names: list[str] = (), dictionary: dict | None = None) -> list[dict]:
    """One case per `dashboard` event, or `answer` event of a conversation, that has a question, built from the events
    of the same session and dashboard. An answer that failed the validator, or that only fixed the errors of the
    dashboard before it (its question is the correction message), makes no case."""
    by_view = defaultdict(list)
    for event in events:
        by_view[(event.get("session"), event.get("dashboard"))].append(event)
    built = []
    for view in by_view.values():
        for asked in (event for event in view if is_question(event)):
            if any(event["type"] in ("query_refused", "runtime_error") for event in view):
                continue  # not a right answer: review it by hand
            queries = [event for event in view if event["type"] == "query"]
            if not queries:
                continue  # never shown
            built.append({
                "question": anonymise(asked["question"], names),
                "dictionary": dictionary if dictionary is not None else asked.get("dictionary"),
                "expected": expected(queries),
            })
    # The same question asked again (another visit, another viewer) is one case
    unique = {json.dumps(case, sort_keys=True): case for case in built}
    return list(unique.values())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Logged events -> evaluation cases (one JSON file each).")
    parser.add_argument("events", type=Path, help="the JSONL file of the events")
    parser.add_argument("out", type=Path, help="the folder of the cases")
    parser.add_argument("--names", type=Path, help="a file of names to remove from the questions, one per line")
    parser.add_argument("--dictionary", type=Path, help="a JSON file: the dictionary of every case, instead of the logged one")
    args = parser.parse_args(argv)
    names = args.names.read_text(encoding="utf-8").splitlines() if args.names else []
    dictionary = json.loads(args.dictionary.read_text(encoding="utf-8")) if args.dictionary else None
    with args.events.open(encoding="utf-8") as file:
        found = cases(read_events(file), names, dictionary)
    args.out.mkdir(parents=True, exist_ok=True)
    for number, case in enumerate(found, start=1):
        (args.out / f"case-{number:03d}.json").write_text(json.dumps(case, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(found)} case(s) written to {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
