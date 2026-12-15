"""The outputs of a dashboard: email, Teams, Slack, Google Chat, Excel and PNG (docs/guides/outputs.md).

A document declares them with output tags (<output-email>, <output-teams>...). Three steps: ``Artifact.plan`` gives
the queries with the filters frozen at their defaults (a ``Plan``), ``plan.answers(engine, rights=...)`` answers them,
``plan.render(answers)`` writes the outputs (a ``RenderResult``). ``Artifact.render(engine, rights=...)`` does the
three in one call. Rendering never touches the network; the host sends, with ``result.send(deliveries)``
(``bi_components.channels``, optional and stateless) or its own code.

    result = Artifact(html=html).render(engine, rights=rights, today="2026-12-14", timezone="Europe/Paris")
    smtp.send_message(result.email.to_mime(sender="reports@example.com", to="team@example.com"))

The renderer: BIC_RENDER_BIN, else the executable of a platform wheel, else the bundle of the pure wheel with node.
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
)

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
]
