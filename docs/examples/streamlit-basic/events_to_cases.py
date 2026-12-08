"""Logged events -> evaluation cases: one JSON file per question asked, with what the right dashboard asked.

    BIC_EVENTS_FILE=events.jsonl streamlit run docs/examples/streamlit-basic/app.py
    python docs/examples/streamlit-basic/events_to_cases.py events.jsonl cases/ --names names.txt

It reads the events of `app.py` (one JSON object per line, see the guide "Observability"): the `dashboard` event
the application writes for its fixed dashboard, and the `answer` events of its conversation (the question, the
dictionary), with the `query` events of the same session and dashboard.
For each question it writes a case in the format of `npx bi-components eval` (see the guide "Evaluations"):

    {
      "id": "case-001",
      "question": "How is revenue doing in <name> since <date> compared with last year?",
      "dictionary": {"metrics": [...], "dimensions": [...]},
      "expect": {"queries": [
        {"measures": ["revenue"], "dimensions": [], "time": null, "comparison": "yoy",
         "period": "2026-01-01..2026-11-29", "filtered": ["country"]}
      ]}
    }

One expected query per query the dashboard sent. The events hold the names of the filtered dimensions, never their
values: `filtered` checks that the dimension is filtered, whatever the value. `dictionary` is what the model was
given, for the record: the runner gives the model the file of measures of the set.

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
from collections import defaultdict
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


def expected_queries(queries: list[dict]) -> list[dict]:
    """What the dashboard asked, as a right answer must ask it too: one expected query per distinct query, with its
    measures, dimensions, time, comparison, period and filtered dimensions. The values of a filter (no measure)
    are left out."""
    found = []
    for query in queries:
        if not query.get("measures"):
            continue
        item = {
            "measures": list(query["measures"]),
            "dimensions": list(query.get("dimensions") or []),
            "time": query.get("granularity") or None,
        }
        if query.get("compare"):
            item["comparison"] = query["compare"]
        if query.get("date_range"):
            item["period"] = "..".join(query["date_range"])
        if query.get("filters"):
            item["filtered"] = list(query["filters"])
        if item not in found:
            found.append(item)
    return found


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
                "expect": {"queries": expected_queries(queries)},
            })
    # The same question asked again (another visit, another viewer) is one case: the first view that worked
    unique = {}
    for case in built:
        unique.setdefault(case["question"], case)
    return [{"id": f"case-{number:03d}", **case} for number, case in enumerate(unique.values(), start=1)]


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
    for case in found:
        (args.out / f"{case['id']}.json").write_text(json.dumps(case, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(found)} case(s) written to {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
