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
- `ScheduleError` (also a `RuntimeError`): a scheduled send that failed; `code` says what.
- `RenderError` (also a `RuntimeError`): the renderer of the outputs could not run, or refused the request.
- `ArtifactError` (also a `ValueError`): an artifact (`bi_components.store`) that is refused.
- `SkillError` (also a `ValueError`): a skill (`bi_components.skills`) that is refused.
- `Forbidden`, `NotFound`, `Invalid`: what a store of artifacts or skills refuses, each both an `ArtifactError` and
  a `SkillError`. `Forbidden` (HTTP 403): raised by a primitive of the host, for an object the person may not write
  (read-only) or an action they are not given; `NotFound` (404): no such object; `Invalid` (422): an id, a document
  or a dashboard the store or `Artifact.validate` refuses. Their messages can be shown to the model, which can react
  (save a copy of an object it may not write).

`QueryError` and `BIComponentsError` are also at the root (`from bi_components import QueryError`).
Extension points: none (raise them, catch them).
"""

from __future__ import annotations

__all__ = ["BIComponentsError", "QueryError", "ViewError", "MeasuresError", "ChannelError", "RenderError", "ArtifactError", "SkillError",
           "Forbidden", "NotFound", "Invalid", "QuotaExceeded", "Conflict", "ScheduleError"]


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


class ArtifactError(BIComponentsError, ValueError):
    """An artifact that is refused: an id that is not one, a save or a read the store refuses. Its message can be
    shown to the model."""


class SkillError(BIComponentsError, ValueError):
    """A skill that is refused: a document without its front matter, a name that is no slug, a description missing,
    a save the store refuses. Its message can be shown to the model."""


class Forbidden(ArtifactError, SkillError):
    """The person may not do this: write an object that is read-only for them, or an action the store does not
    give them (its `actions`). Raised by the primitives of the host. HTTP 403."""

    status = 403


class NotFound(ArtifactError, SkillError):
    """No such artifact or skill (for this person). HTTP 404."""

    status = 404


class QuotaExceeded(ArtifactError):
    """Too many sends, as `Policy.check_quota` counts them, or a question over `Policy.chat_quota`: its message is shown to the person. HTTP 429."""

    status = 429


class ScheduleError(BIComponentsError, RuntimeError):
    """A scheduled send that failed (`run_schedule`): `code` says what (author, artifact, output, destination, quota,
    send), `schedule_id` which, `sends` what was sent nevertheless. Its message can be shown: never an address."""

    def __init__(self, code: str, message: str, *, schedule_id: str = "") -> None:
        super().__init__(message)
        self.code, self.schedule_id, self.sends = code, schedule_id, ()


class Conflict(ArtifactError):
    """Another version was saved since the one the person worked on (`expected_version`): `version`, `author` and
    `created_at` are those of the latest. HTTP 409."""

    status = 409

    def __init__(self, message: str, *, version: int, author: str | None = None, created_at: str = ""):
        super().__init__(message)
        self.version, self.author, self.created_at = version, author, created_at


class Invalid(ArtifactError, SkillError):
    """An id, a document or a dashboard that is refused: by the store (an id that is not one, a SKILL.md without its
    front matter) or by `Artifact.validate`. HTTP 422."""

    status = 422
