### Changed: the playground's addresses of before 1.35 are no longer redirected

1.35.0 redirected the playground's old addresses to the new ones. Before 2.0 nothing old is kept: they now open a new
conversation.

| Before (1.35.0) | After |
|---|---|
| `playground/?c=<id>` redirected to `playground/chat/<id>` | write `playground/chat/<id>` |
| `playground/?artifact=<id>&version=<n>` redirected | write `playground/artifact/<id>?version=<n>` |
| `playground/?view=artifacts&output=<kind>` redirected | write `playground/artifacts?tab=<kind>` |
| `playground/?view=skills&skill=<id>` redirected | write `playground/skills/<id>` |

The address of the playground once served by Streamlit, `examples/playground-streamlit/`, no longer leads to the
playground either: write `examples/playground/`.
