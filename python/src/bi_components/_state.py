"""Results kept in the document: the entries of state a server writes in the result of `show_dashboard`. Private:
`bi_components.mcp` uses it.

    html = _with_state(html, {result_id: {"contract": 2, "columns": [...], "rows": [...], "meta": {"computed_at": ...}}})

A component whose `table` names a result of the tool `query_data` (`q_` and eight hexadecimal digits) reads its
rows in the page, in `<script type="application/json" data-bi-state="q_...">`, never from the engine: the client
keeps the result of the tool with the conversation, and the dashboard shows the same figures when it is reopened.
Only the server writes these entries; any entry already in the HTML (written by a model) is removed first.
The browser side is `src/state_results.js`.
"""

from __future__ import annotations

import json
import re
from typing import Any, Iterable

__all__: list[str] = []

# The name of a result of query_data, as table="..." cites it
STATE_RESULT = re.compile(r"q_[0-9a-f]{8}")

# table="q_..." in any tag, with any quotes (the validator reads the same attributes)
_CITED = re.compile(r"""\stable\s*=\s*(?:"\s*(q_[0-9a-f]{8})\s*"|'\s*(q_[0-9a-f]{8})\s*'|(q_[0-9a-f]{8})(?=[\s/>]))""", re.IGNORECASE)
# An entry of state, as anyone wrote it: removed before the server writes its own
_ENTRY = re.compile(r"<script\b[^>]*\bdata-bi-state\b[^>]*>[\s\S]*?(?:</script\s*>|\Z)", re.IGNORECASE)
_COMMENT = re.compile(r"<!--[\s\S]*?(?:-->|\Z)")


def _is_state_result(table: Any) -> bool:
    """Whether `table` names a result of query_data."""
    return isinstance(table, str) and STATE_RESULT.fullmatch(table.strip()) is not None


def _cited_results(html: Any) -> list[str]:
    """The results of query_data the tags of a dashboard cite (`table="q_..."`), in the order of the page, once each.
    A tag in an HTML comment cites nothing."""
    text = _COMMENT.sub("", _without_state(str(html or "")))
    found = (next(group for group in match.groups() if group) for match in _CITED.finditer(text))
    return list(dict.fromkeys(found))


def _without_state(html: Any) -> str:
    """The HTML without any entry of state: only the server writes them."""
    return _ENTRY.sub("", str(html or ""))


def _state_block(result_id: str, entry: dict[str, Any]) -> str:
    """One entry of state: `{"contract", "columns", "rows", "meta"}` as JSON in a <script> that nothing in it can
    close. The entry says the contract it was computed with (`_compute` of `bi_components.mcp`): the page refuses
    another one, or none."""
    if not _is_state_result(result_id):
        raise ValueError(f"{str(result_id)[:40]} is not the name of a result of query_data (q_ and 8 hexadecimal digits)")
    text = json.dumps(entry, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    text = text.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return f'<script type="application/json" data-bi-state="{result_id}">{text}</script>'


def _with_state(html: Any, entries: dict[str, dict[str, Any]], *, only: Iterable[str] | None = None) -> str:
    """The HTML without the entries anyone wrote, then one entry per result it cites that `entries` has (or those of
    `only`). The entries go at the end of the page."""
    cited = _cited_results(html) if only is None else list(only)
    blocks = [_state_block(result_id, entries[result_id]) for result_id in cited if result_id in entries]
    text = _without_state(html).rstrip()
    return "\n".join([text, *blocks]) + "\n" if blocks else text + "\n"
