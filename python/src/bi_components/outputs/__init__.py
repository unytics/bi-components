"""The outputs of a dashboard: email, Teams, Slack, Google Chat, Excel and PNG (docs/guides/outputs.md).

A document declares them with output tags (<output-email>, <output-teams>...). Three steps: ``plan`` gives the queries
with the filters frozen at their defaults, your engine answers them (``answers_from``), ``render`` writes the
outputs. ``Engine.render_outputs`` (and ``Artifact.render``) does the three in one call. BI Components renders and
never sends: the host delivers.

    result = engine.render_outputs(html, today="2026-12-14", timezone="Europe/Paris")   # or Artifact(html=html).render(engine)
    smtp.send_message(result.email.to_mime(sender="reports@example.com", to="team@example.com"))
"""

from ._api import (
    Attachment,
    CardOutput,
    EmailOutput,
    File,
    Image,
    Plan,
    PngOutput,
    Query,
    RenderError,
    RenderResult,
    XlsxOutput,
    answers,
    answers_from,
    plan,
    render,
    renderer_command,
)
from ._key import canonical_json, query_key

__all__ = [
    "Attachment",
    "CardOutput",
    "EmailOutput",
    "File",
    "Image",
    "Plan",
    "PngOutput",
    "Query",
    "RenderError",
    "RenderResult",
    "XlsxOutput",
    "answers",
    "answers_from",
    "canonical_json",
    "plan",
    "query_key",
    "render",
    "renderer_command",
]
