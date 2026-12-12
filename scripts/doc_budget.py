"""The word budgets of the documentation (CONTRIBUTING.md, "Write the docs").

A page says its type in its front matter (`budget: guide`); the README of an example (docs/examples/*/README.md) is
of type readme, and the <template id="how-it-works"> of an example app of type how-it-works. Words are counted
outside code: fenced blocks, inline code, HTML tags and diagrams are left out.

    python3 scripts/doc_budget.py            # warnings only
    python3 scripts/doc_budget.py --strict   # fails on a page over its budget, or without a diagram
"""

import re
import sys
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
BUDGETS = {"get-started": 300, "guide": 800, "home": 600, "how-it-works": 150, "readme": 700}
DIAGRAM = re.compile(r"<svg|assets/diagrams/[\w-]+\.svg")


def words(text):
    text = re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S)  # front matter
    text = re.sub(r"^([ \t]*)(```|~~~).*?^\1\2", "", text, flags=re.S | re.M)  # fenced code
    text = re.sub(r"<svg.*?</svg>|<pre.*?</pre>|<script.*?</script>|<style.*?</style>", "", text, flags=re.S)
    text = re.sub(r"`[^`\n]*`|<[^>]+>|^--8<--.*$|\]\([^)]*\)|\{[^}\n]*\}", " ", text, flags=re.M)
    return len(re.findall(r"[^\W_]+(?:['’][^\W_]+)?", text))


def pages():
    for path in sorted(DOCS.rglob("*.md")):
        if "node_modules" in path.parts:
            continue
        text = path.read_text()
        kind = re.match(r"---\n(?:.*\n)*?budget:\s*([\w-]+)", text)
        if kind:
            yield path, kind.group(1), text
        elif path.name == "README.md" and path.parent.parent == DOCS / "examples":
            yield path, "readme", text
    for path in sorted((DOCS / "examples").rglob("*.html")):
        if "node_modules" in path.parts or "build" in path.parts or "dist" in path.parts:
            continue
        for block in re.findall(r'<template id="how-it-works">(.*?)</template>', path.read_text(), flags=re.S):
            yield path, "how-it-works", block


def problems(path, kind, text):
    count, budget = words(text), BUDGETS.get(kind)
    if budget and count > budget:
        yield f"{count} words, budget {budget}"
    if kind in ("get-started", "guide", "how-it-works", "readme") and not DIAGRAM.search(text):
        yield "no diagram"
    if kind == "guide":
        blocks = re.findall(r"^([ \t]*)```.*?\n(.*?)^\1```", text, flags=re.S | re.M)
        if len(blocks) > 4:
            yield f"{len(blocks)} code blocks, at most 4"
        for _, block in blocks:
            if block.count("\n") > 15:
                yield f"a code block of {block.count(chr(10))} lines, at most 15"


def main(strict):
    found = 0
    for path, kind, text in pages():
        for problem in problems(path, kind, text):
            found += 1
            print(f"{'error' if strict else 'warning'}: {path.relative_to(DOCS.parent)} ({kind}): {problem}")
    print(f"{found} page(s) over budget" if found else "Every page is within its budget")
    return 1 if strict and found else 0


if __name__ == "__main__":
    sys.exit(main("--strict" in sys.argv))
