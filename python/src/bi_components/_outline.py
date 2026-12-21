"""The outline of a dashboard and the kinds of its outputs: what a card of it draws (its thumbnail) and filters on,
read from its HTML, with no query and no frame. `ArtifactSummary` carries both, computed once when a version is saved
(`ArtifactStore`), so that a list of artifacts never reads their HTML again.

`artifactOutline` of bi-components-chat.js reads the same outline in the page, for a dashboard not saved yet: the two
are kept equal by a test on the same HTML (tests/chat_bricks.test.mjs, python/tests/test_store.py)."""

from __future__ import annotations

from html.parser import HTMLParser
from typing import Any

# The components an outline draws, by the kind of their glyph; the others (filters, sources, outputs) are not drawn
OUTLINE_KINDS = {
    "score-card": "kpi", "line-chart": "line", "area-chart": "line", "bar-chart": "bar", "bar-chart-grid": "bar",
    "histogram-chart": "bar", "waterfall-chart": "bar", "funnel-chart": "bar", "pie-chart": "pie", "doughnut-chart": "pie",
    "scatter-chart": "scatter", "data-table": "table", "heatmap-chart": "table", "measures-explorer": "table", "bi-markdown": "text",
}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
# The kinds of the outputs, in the order of their tabs (src/outputs/kinds.js)
OUTPUT_KINDS = ("email", "teams", "slack", "google_chat", "xlsx", "png")


class _Outline(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self.stack: list[dict] = []
        self.run: tuple[int, list] | None = None   # consecutive score-cards share a row (layout.css): (depth, row)

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        parent = self.stack[-1] if self.stack else None
        # A tab group shows its first panel: what the others hold is not drawn
        hidden = bool(parent and parent["hidden"])
        if parent and parent["tag"] == "tab-group":
            parent["panels"] += 1
            hidden = hidden or parent["panels"] > 1
        row = next((entry["row"] for entry in reversed(self.stack) if entry["row"] is not None), None)
        kind = OUTLINE_KINDS.get(tag)
        run = self.run if self.run is not None and self.run[0] == len(self.stack) else None
        self.run = None
        if kind and not hidden:
            if row is not None:
                row.append(kind)
            elif run is not None and kind == "kpi":
                run[1].append(kind)
                self.run = run
            else:
                self.rows.append([kind])
                self.run = (len(self.stack), self.rows[-1]) if kind == "kpi" else None
        if tag in VOID:
            return
        entry = {"tag": tag, "hidden": hidden, "panels": 0, "row": None}
        if tag == "bi-row" and not hidden:
            entry["row"] = []
            self.rows.append(entry["row"])
        self.stack.append(entry)

    def handle_startendtag(self, tag: str, attrs: Any) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in VOID and self.stack and self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_endtag(self, tag: str) -> None:
        if any(entry["tag"] == tag for entry in self.stack):
            while self.stack.pop()["tag"] != tag:
                pass


def outline(html: str, *, rows: int = 4, per_row: int = 4) -> list[list[str]]:
    """The outline of a dashboard: its first `rows` rows, each the kinds of its components (kpi, line, bar, pie,
    scatter, table, text), as layout.css lays them out (a <bi-row>, consecutive score cards on one row; the first panel
    of a <tab-group>). [] for a page it cannot read: an outline is a nicety."""
    parser = _Outline()
    try:
        parser.feed(html or "")
        parser.close()
    except Exception:  # noqa: BLE001 - a dashboard it cannot read has no outline
        return []
    return [row[:per_row] for row in parser.rows if row][:rows]


def output_kinds(html: str) -> list[str]:
    """The kinds of the outputs a dashboard declares (`Artifact.outputs`), once each, in the order of OUTPUT_KINDS.
    []: a dashboard for the web only, or one it cannot read."""
    from .store import Artifact

    try:
        declared = {output["kind"] for output in Artifact(html=html or "").outputs}
    except Exception:  # noqa: BLE001 - like the outline: a dashboard it cannot read declares nothing
        return []
    return [kind for kind in OUTPUT_KINDS if kind in declared]
