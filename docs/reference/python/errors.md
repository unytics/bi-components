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
class SkillError(BIComponentsError, ValueError)        # a refused skill: its front matter, its name, a read-only store
```

``` python
from bi_components import QueryError
from bi_components.errors import MeasuresError

raise QueryError("Unknown measure: profit")  # shown where the chart would be
```

`engine.answer` shows the message of a `QueryError` only: any other exception, a `BIComponentsError` too, is "Query failed", its detail in the log. See [What each function checks](engines.md#what-each-function-checks).
