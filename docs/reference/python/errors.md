# Errors

`bi_components.errors`: every exception of the package. The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Errors: bi_components.errors { #errors }

Every exception of the package is in `bi_components.errors`, and each is a `BIComponentsError`. `QueryError` and `BIComponentsError` are also at the root.

``` python
class BIComponentsError(Exception)
class QueryError(BIComponentsError, ValueError)        # a refused query; its message can be shown
class ViewError(QueryError)                            # a refused <source-view>; .code, one of views.VIEW_ERRORS
class MeasuresError(BIComponentsError, ValueError)     # a refused file of measures; .errors, every problem
class ChannelError(BIComponentsError, ValueError)      # a channel refused before sending; never the address
class RenderError(BIComponentsError, RuntimeError)     # the renderer of the outputs could not run
class ArtifactError(BIComponentsError, ValueError)     # a refused artifact: an id, a save or a read the store refuses
class SkillError(BIComponentsError, ValueError)        # a refused skill: its front matter, its name, a save refused
class Forbidden(ArtifactError, SkillError)             # status 403: an object the person may not write, an action not given
class NotFound(ArtifactError, SkillError)              # status 404: no such artifact or skill, for this person
class QuotaExceeded(ArtifactError)                     # status 429: Policy.check_quota refuses a send
class ScheduleError(ArtifactError)                     # a schedule that did not send; .code, .schedule_id, .sends
class Conflict(ArtifactError)                          # status 409: another version was saved since; .version, .author, .created_at
class Invalid(ArtifactError, SkillError)               # status 422: an id, a document or a dashboard refused
```

``` python
from bi_components import QueryError
from bi_components.errors import MeasuresError

raise QueryError("Unknown measure: profit")  # shown where the chart would be
```

`engine.answer` shows the message of a `QueryError` only: any other exception, a `BIComponentsError` too, is "Query failed", its detail in the log. See [What each function checks](engines.md#what-each-function-checks).

`Forbidden`, `NotFound` and `Invalid` are what a store of [artifacts](artifacts.md#artifactstore) or [skills](skills.md) refuses, each both an `ArtifactError` and a `SkillError`, with its HTTP `status`. The methods of the stores raise `Invalid` for a text that is no id and `Forbidden` in a read-only store; your [`Policy`](artifacts.md#policy) raises them with the message to show. `ScheduleError` is what a run of a [schedule](artifacts.md#schedules) gives your monitoring: its message for a person, and its `code`: `author` (unknown, or without the rights any more), `artifact` (deleted), `output` (not in the page any more), `destination` (deleted, or off), `quota`, `send` (refused by the channel). Their messages can be shown to the model: `save_artifact`, `get_skill` and `save_skill` tell it, and it can react (save a copy of an object it may not write).
