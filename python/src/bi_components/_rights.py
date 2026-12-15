"""The rights of a viewer, in one place: their type, their check against what an engine knows, their canonical text.

`rights` is `{dimension: allowed values}` (a dimension, or a column for SQL a model wrote), or None. None and `{}`
both read every row: None is how a host writes it, `{}` a viewer restricted on nothing. A dimension allowed no
value (`[]`) reads nothing. A right on a name the engine does not know is refused ("Access denied"): it never
reads more rows than the right allows by being ignored.
"""

from __future__ import annotations

import json
from typing import Any, Iterable, Mapping, Optional

from .errors import QueryError

# `{dimension: allowed values}`, or None (every row). An allowed value alone is a list of one.
Rights = Optional[Mapping[str, Any]]


def checked_rights(rights: Any) -> dict[str, Any] | None:
    """`rights` as a dict (None stays None). Raises `TypeError` for anything but None or a mapping of names."""
    if rights is None:
        return None
    if not isinstance(rights, Mapping) or not all(isinstance(name, str) and name for name in rights):
        raise TypeError("rights is {dimension: allowed values}, or None for every row")
    return dict(rights)


def refuse_unknown_rights(rights: Any, known: Iterable[str], what: str = "a dimension of this engine") -> None:
    """Raises `QueryError("Access denied: ...")` when a right names something `known` does not hold: a right that
    would be ignored would read every row."""
    names = set(known)
    unknown = sorted(str(name) for name in (rights or {}) if name not in names)
    if unknown:
        raise QueryError(f"Access denied: the rights of the viewer name {', '.join(unknown)[:200]}, which is not {what}")


def canonical_rights(rights: Any) -> str:
    """The rights as one text, the same for the same rights whatever their order: what a result is bound to.
    None and `{}` (every row) are the same text."""
    rights = checked_rights(rights)
    if not rights:
        return "*"
    def values(allowed: Any) -> list:
        items = list(allowed) if isinstance(allowed, (list, tuple, set, frozenset)) else [allowed]
        return sorted((json.dumps(item, sort_keys=True, default=str) for item in items))
    return json.dumps({name: values(allowed) for name, allowed in rights.items()}, sort_keys=True, separators=(",", ":"))
