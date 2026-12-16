"""The exceptions of the package, in one place.

    from bi_components.errors import BIComponentsError, QueryError

    try:
        engine.answer(body, rights=rights)
    except BIComponentsError:   # any refusal of the package
        ...

- `BIComponentsError`: the base of every exception below. Catch it to catch them all.
- `QueryError` (also a `ValueError`): a query that is refused. Its message is written for the author of the
  dashboard, so it can be shown: `engine.answer` shows it, and only it (any other exception is "Query failed").
- `ViewError` (a `QueryError`): a view (`<source-view>`) that is refused; `code` is one of `views.VIEW_ERRORS`.
- `MeasuresError` (also a `ValueError`): a file of measures that is refused; `errors` lists every problem found.
- `ChannelError` (also a `ValueError`): a channel of `bi_components.channels` refused before anything was sent.
- `RenderError` (also a `RuntimeError`): the renderer of the outputs could not run, or refused the request.
- `SkillError` (also a `ValueError`): a skill (`bi_components.skills`) that is refused: a document without its front
  matter, a name that is no slug, a save the store refuses. Its message can be shown to the model.

`QueryError` and `BIComponentsError` are also at the root (`from bi_components import QueryError`).
Extension points: none (raise them, catch them).
"""

from __future__ import annotations

__all__ = ["BIComponentsError", "QueryError", "ViewError", "MeasuresError", "ChannelError", "RenderError", "SkillError"]


class BIComponentsError(Exception):
    """The base of the exceptions of the package."""


class QueryError(BIComponentsError, ValueError):
    """A query that is refused. Its message is written for the author of the dashboard: it can be shown."""


class ViewError(QueryError):
    """A view that is refused: `code` is one of `VIEW_ERRORS`, the message is written for the model."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class MeasuresError(BIComponentsError, ValueError):
    """A file of measures that is refused. `errors` lists every problem found."""

    def __init__(self, errors: list[str], source: str = "The file of measures"):
        self.errors = errors
        super().__init__(f"{source} is refused:\n" + "\n".join(f"- {error}" for error in errors))


class ChannelError(BIComponentsError, ValueError):
    """A channel refused before anything was sent: a wrong address, a wrong output. Its message never holds the
    address, the key or the recipients."""


class RenderError(BIComponentsError, RuntimeError):
    """The renderer could not run, or refused the request (a document without the outputs asked, a wrong day)."""


class SkillError(BIComponentsError, ValueError):
    """A skill that is refused: a document without its front matter, a name that is no slug, a description missing,
    a save the store refuses (read-only, a name of a certified skill). Its message can be shown to the model."""
