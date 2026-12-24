"""Plan, answer and render the outputs of a dashboard from Python: the renderer of the package (``bic-render``) does
the rendering, so that a Python render and a Node render cannot differ. Rendering never touches the network: the host
sends (SMTP, Microsoft Graph, a Slack bot, a Teams workflow, a Google Chat webhook), with ``bi_components.channels``
(optional, stateless) or its own code.

    from bi_components import Artifact

    plan = Artifact(html=html).plan(today="2026-12-14", timezone="Europe/Paris")
    answers = plan.answers(engine, rights=rights)            # your engine, your credentials
    result = plan.render(answers, link="https://example.com/dashboards/sales")
    # the same in one call: Artifact(html=html).render(engine, rights=rights, ...)
    result.email.to_eml(sender="reports@example.com", to=["team@example.com"])
    result.teams.payload                                     # POST it to a Teams workflow
"""

from __future__ import annotations

import base64
import json
import logging
import os
import shutil
import subprocess
from dataclasses import dataclass, field
from datetime import date, datetime, timezone as tz
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable, Iterable

from ..answer import check_answer, columns_for, holds_variations
from ..contract import CONTRACT
from ..errors import QueryError, RenderError
from ..origin import _serving
from .._rights import Rights
from ._key import query_key

log = logging.getLogger("bi_components")
# What an output says of a query that failed: never the text of the exception, which may hold a host, a user, a path
FAILED = "Query failed"

PACKAGE = Path(__file__).resolve().parents[1]
REPOSITORY = PACKAGE.parents[2]
# One render may draw many charts; a renderer that does not answer in this time is stopped
TIMEOUT = 300
# Microsoft Graph sendMail in JSON takes attachments up to 3 MB each (larger: the MIME message, or an upload session)
GRAPH_ATTACHMENT = 3 * 1024 * 1024


# ---------------------------------------------------------------------------
# The renderer
# ---------------------------------------------------------------------------


def _node() -> str | None:
    return shutil.which("node")


def _renderer_command() -> list[str]:
    """The command that runs the renderer, in this order: BIC_RENDER_BIN (an executable, or a .cjs/.mjs file run by
    node: for a host that brings its own), the executable of a platform wheel (``_bin/bic-render``), the bundle of the pure wheel with the
    system's node (``_bin/bic-render.cjs``), the repository's ``bin/bi-components.mjs render`` with node."""
    given = os.environ.get("BIC_RENDER_BIN")
    if given:
        path = Path(given)
        if path.suffix in (".cjs", ".mjs", ".js"):
            node = _node()
            if node is None:
                raise RenderError(f"BIC_RENDER_BIN={given} needs node on the PATH")
            return [node, str(path)]
        return [str(path)]
    for name in ("bic-render.exe", "bic-render"):
        executable = PACKAGE / "_bin" / name
        if executable.is_file():
            return [str(executable)]
    bundle = PACKAGE / "_bin" / "bic-render.cjs"
    node = _node()
    if bundle.is_file():
        if node is None:
            raise RenderError(
                "This bi-components wheel renders with the system's Node.js (18 or later), which is not on the PATH. "
                "Install Node.js, or the wheel of your platform, which carries its own renderer."
            )
        return [node, str(bundle)]
    cli = REPOSITORY / "bin" / "bi-components.mjs"
    if cli.is_file() and node is not None:
        return [node, str(cli), "render"]
    raise RenderError(
        "No renderer: this bi-components package was built without one. Install a wheel from PyPI (the wheel of "
        "your platform carries its own; the pure wheel needs Node.js 18+ on the PATH), set BIC_RENDER_BIN to a "
        "renderer, or from the repository build it (node scripts/build_renderer.mjs, then BIC_RENDERER=js pip "
        "install ./python)."
    )


# What the renderer is given of the environment of the host: where its programs, its libraries and its temporary files
# are, and its time zone; never a credential
ENVIRONMENT = ("PATH", "LD_LIBRARY_PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "TZ")


def _call(request: dict, components: Iterable[str | os.PathLike] = ()) -> dict:
    """One request to the renderer. `components`: the modules of components defined outside the library, which it
    loads first (`--components`)."""
    modules = [str(Path(module).resolve()) for module in components]
    command = [*_renderer_command(), *(argument for module in modules for argument in ("--components", module)), "--stdin"]
    try:
        done = subprocess.run(command, input=json.dumps(request).encode("utf-8"), capture_output=True, timeout=TIMEOUT, check=False,
                              env={name: os.environ[name] for name in ENVIRONMENT if name in os.environ})
    except subprocess.TimeoutExpired as error:
        raise RenderError(f"The renderer did not answer in {TIMEOUT} s") from error
    except OSError as error:
        raise RenderError(f"The renderer could not start ({command[0]}): {error}") from error
    try:
        result = json.loads(done.stdout.decode("utf-8"))
    except ValueError as error:
        detail = done.stderr.decode("utf-8", "replace").strip()[-2000:]
        raise RenderError(f"The renderer failed (exit {done.returncode}): {detail}") from error
    if result.get("error"):
        if result.get("usage"):
            raise ValueError(result["error"])
        raise RenderError(result["error"])
    return result


# ---------------------------------------------------------------------------
# The plan and its answers
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Query:
    """One query of the plan: its key, the query (the spec your engine answers), the components that show it.
    Extension points: none (a value)."""

    key: str
    spec: dict
    components: list[str]


@dataclass(frozen=True)
class Plan:
    """The queries of the outputs of a dashboard, with the filters frozen at their defaults (``Artifact.plan``).
    ``complete``: with their answers, the outputs can be rendered; otherwise ``next`` gives the queries that follow.
    ``raw`` is the JSON of the plan. ``answers`` gives the answers file, ``render`` the outputs.
    Extension points: none (a value)."""

    as_of: str
    timezone: str
    state: dict
    selection: list[dict]
    queries: list[Query]
    outputs: list[dict]
    raw: dict = field(repr=False)
    html: str = field(default="", repr=False)
    components: tuple = field(default=(), repr=False)
    complete: bool = True
    known: dict = field(default_factory=dict, repr=False)
    asked: tuple | None = field(default=None, repr=False)

    def next(self, answers: dict) -> Plan:
        """The plan after ``answers`` (the answers file of this one), while it is not ``complete``: a
        ``<script type="dashboard">`` asks its queries round after round, then the outputs ask those of the page it
        leaves. Its ``queries`` are the ones still to answer, and the file its ``answers`` gives holds every answer so
        far. For the same outputs, day, timezone and components."""
        return _plan(self.html, self.asked, today=self.as_of, timezone=self.timezone, components=self.components, known=answers)

    def answers(self, engine: Any, *, rights: Rights, frozen_by: str | None = None,
                computed_at: datetime | str | None = None) -> dict:
        """The answers file of the plan (the JSON ``render`` reads): each query answered by
        ``engine.query(spec, rights=rights)`` (an ``Engine``), with ``rights`` handed as they are (required): those of
        whoever the outputs are for (the owner of a scheduled send, each recipient, the author of a shared artifact).
        The library never reads them; for the engines of this package they are ``{dimension: allowed values}`` and
        ``rights=None`` reads every row.

        A query that raises (a ``QueryError`` or any other exception) is written in ``errors`` as "Query failed",
        never with the text of the exception, which goes to the log (logger ``bi_components``). The outputs that
        need it are then not rendered, unless ``allow_errors``. ``frozen_by``: who froze the figures; ``computed_at``: when (now by
        default). meta.sql is dropped. ``Artifact.render`` also gives the exceptions (``RenderResult.query_errors``)."""
        return _answers_with_errors(self, engine, rights=rights, frozen_by=frozen_by, computed_at=computed_at)[0]

    def answers_from(self, run: Callable[[dict], Any], *, frozen_by: str | None = None,
                     computed_at: datetime | str | None = None) -> dict:
        """The answers file of the plan from your own function ``run(spec) -> {"columns", "rows", "meta"}`` (which
        applies the rights itself; the rows alone get the columns of the query, ``columns_for(spec)``, with the
        variation columns when the first row holds ``<m>_variation``). What it raises, or an answer
        that does not describe its rows in ``columns``, is written as ``answers`` writes it."""
        return _answers_from(self, run, frozen_by=frozen_by, computed_at=computed_at)[0]

    def answers_from_results(self, results: dict[str, dict], *, errors: dict[str, str] | None = None,
                             frozen_by: str | None = None, computed_at: datetime | str | None = None) -> dict:
        """The answers file of the plan from the results of your own runs: ``results`` by the key of each query
        (``{"columns", "rows", "meta"}``, or the rows alone, which get ``columns_for(spec)``), ``errors`` by key (the
        message the outputs show: write one a reader may see). A key the plan does not have is refused, and so is an
        answer that does not describe its rows in ``columns`` (``check_answer``: a ``ValueError``)."""
        return _answers(self, results, computed_at=computed_at, errors=errors, frozen_by=frozen_by)

    def render(self, answers: dict, *, outputs: str | Iterable[str] | None = None, link: str | None = None,
               link_hosts: Iterable[str] | None = None, allow_errors: bool = False, today: date | str | None = None,
               timezone: str | None = None, lang: str | None = None, now: datetime | str | None = None,
               note: str | dict | None = None) -> RenderResult:
        """The outputs of the dashboard of the plan, rendered from ``answers`` (``answers``, or the answers file a host
        wrote): a ``RenderResult``. ``outputs``: this output, or these; all by default. ``link``: the address of
        "Open the dashboard"; ``link_hosts``: the hosts a link may go to; ``allow_errors``: render an output whose
        queries failed, with "Not available" in their place; ``lang``; ``now``: the time of the render (ISO 8601),
        for files that do not change between two runs. ``note``: what an email or a card says first, a text, or
        ``{"by", "scheduled", "rights_of"}``, who sends it, written in its language. ``timezone`` defaults to the plan's."""
        if not self.html:
            raise RenderError("This plan has no dashboard: make it with Artifact(html=...).plan()")
        return _render(self.html, answers, outputs, link=link, link_hosts=link_hosts, allow_errors=allow_errors,
                       today=today, timezone=timezone or self.timezone, lang=lang, now=now, components=self.components, note=note)


def _asked(output: str | Iterable[str] | None) -> list[str] | None:
    if output is None:
        return None
    return [output] if isinstance(output, str) else list(output) or None


def _day(value: date | str | None) -> str | None:
    return value.isoformat() if isinstance(value, date) else value


def _plan(html: str, output: str | Iterable[str] | None = None, *, today: date | str | None = None, timezone: str | None = None,
          components: Iterable[str | os.PathLike] = (), known: dict | None = None) -> Plan:
    """The plan of a document: the queries its outputs need, once each. ``output``: only this one, or these (an
    id, or a kind: email, teams, slack, google_chat, xlsx, png); all by default. ``today`` (today in ``timezone`` by
    default) is the day the periods are computed from. ``components``: the modules of the components defined outside
    the library, which the renderer loads (``bi-components render --components``); kept for ``Plan.render``."""
    components, asked = tuple(components), _asked(output)
    options = {key: value for key, value in {"today": _day(today), "timezone": timezone, "outputs": asked}.items() if value}
    request = {"command": "plan", "html": html, "options": options}
    raw = _call({**request, "answers": known} if known else request, components)["plan"]
    return Plan(
        as_of=raw["as_of"],
        timezone=raw["timezone"],
        state=raw["state"],
        selection=raw.get("selection", []),
        queries=[Query(key=query["key"], spec=query["spec"], components=query.get("components", [])) for query in raw["queries"]],
        outputs=raw["outputs"],
        raw=raw,
        html=html,
        components=components,
        complete=raw["complete"],
        known=known or {},
        asked=tuple(asked) if asked else None,
    )


def _now() -> str:
    return datetime.now(tz.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _answers(the_plan: Plan, results: dict[str, dict], *, computed_at: datetime | str | None = None, errors: dict[str, str] | None = None,
            frozen_by: str | None = None) -> dict:
    """The answers file of a plan from your own runs: ``results`` by key (``{"columns", "rows", "meta"}``), ``errors``
    by key (a message). meta.sql is dropped. A key the plan does not have is refused, and so is an answer that does
    not describe its rows (``check_answer``)."""
    specs = {query.key: query.spec for query in the_plan.queries}
    keys = set(specs)
    unknown = [key for key in [*results, *(errors or {})] if key not in keys]
    if unknown:
        raise ValueError(f"Not a key of the plan: {', '.join(unknown)}")
    when = computed_at.astimezone(tz.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if isinstance(computed_at, datetime) else computed_at
    out: dict[str, Any] = {
        "contract": CONTRACT,
        "computed_at": when or _now(),
        "as_of": the_plan.as_of,
        "timezone": the_plan.timezone,
        "state": the_plan.state,
        "answers": {**the_plan.known.get("answers", {}), **{key: _clean(answer, specs[key]) for key, answer in results.items()}},
    }
    if frozen_by:
        out["frozen_by"] = frozen_by
    failed = {**the_plan.known.get("errors", {}), **{key: {"message": str(message)} for key, message in (errors or {}).items()}}
    if failed:
        out["errors"] = failed
    return out


def _clean(answer: Any, spec: Any) -> dict:
    """An answer of the file: the rows alone get the columns of their query; meta.sql is dropped; checked against
    the query (``check_answer``, a ``ValueError`` saying what to write)."""
    if isinstance(answer, dict):
        answer = dict(answer)
    else:
        rows = list(answer or [])
        if isinstance(spec, dict) and spec.get("mode") in ("semantic", "table"):
            columns = columns_for(spec, variation_columns=holds_variations(spec, rows))
        else:  # a named query names no column: the keys of its rows
            columns = [{"name": str(name)} for name in dict.fromkeys(key for row in rows if isinstance(row, dict) for key in row)]
        answer = {"columns": columns, "rows": rows}
    if isinstance(answer.get("meta"), dict):
        answer["meta"] = {key: value for key, value in answer["meta"].items() if key != "sql"}
    return check_answer(spec, json.loads(json.dumps(answer, default=str)))


def _answers_from(the_plan: Plan, run: Callable[[dict], Any], *, frozen_by: str | None = None,
                  computed_at: datetime | str | None = None) -> tuple[dict, dict[str, Exception]]:
    """The answers file of a plan, and the exceptions by key: ``run(spec)`` answers each query (``engine.query``, or
    your own function that returns ``{"columns", "rows", "meta"}``). A query that raises, or whose answer does not
    describe its rows, is written in ``errors``
    as "Query failed", whatever the exception (the outputs go to people who are not the author of the dashboard),
    and the exception goes to the log. The outputs that need it are then not rendered, unless ``allow_errors``.
    meta.sql is dropped."""
    results: dict[str, Any] = {}
    errors: dict[str, str] = {}
    failures: dict[str, Exception] = {}
    for query in the_plan.queries:
        if query_key(query.spec) != query.key:
            raise RenderError(f"The key of a query of the plan is not its own ({query.key}): the plan was changed")
        try:
            results[query.key] = _clean(run(query.spec), query.spec)
        except Exception as error:  # noqa: BLE001 - every refusal of the engine becomes an error of the file
            failures[query.key] = error
            errors[query.key] = FAILED
            if isinstance(error, QueryError):
                log.info("A query of the outputs was refused (%s): %s", query.key, error)
            else:
                log.exception("A query of the outputs failed (%s)", query.key)
    return _answers(the_plan, results, computed_at=computed_at, errors=errors, frozen_by=frozen_by), failures


def _answers_with_errors(the_plan: Plan, engine: Any, *, rights: Rights, frozen_by: str | None = None,
                         computed_at: datetime | str | None = None) -> tuple[dict, dict[str, Exception]]:
    """``Plan.answers``, and the exceptions of the queries that failed, by key."""
    if not (hasattr(engine, "query") and callable(engine.query)):
        raise TypeError("plan.answers takes an Engine: answers_from(run) for a function, answers_from_results(results) for your results")
    with _serving("render"):   # query_origin(): a render (Artifact.render says which artifact)
        return _answers_from(the_plan, lambda spec: engine.query(spec, rights=rights), frozen_by=frozen_by, computed_at=computed_at)


# ---------------------------------------------------------------------------
# The outputs
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class File:
    """A file of the render: its name (``teams.json``, ``email/chart-1.png``), its type, its bytes.
    Extension points: none (a value)."""

    name: str
    type: str
    data: bytes


@dataclass(frozen=True)
class Image:
    """Extension points: none (a value)."""
    filename: str
    data: bytes
    alt: str
    width: int | None = None
    height: int | None = None
    content_id: str | None = None


@dataclass(frozen=True)
class Attachment:
    """Extension points: none (a value)."""
    filename: str
    type: str
    data: bytes


def _recipients(value: str | Iterable[str] | None) -> list[str]:
    if value is None:
        return []
    return [value] if isinstance(value, str) else list(value)


@dataclass(frozen=True)
class EmailOutput:
    """The email: subject, preheader, HTML (table layout, inline styles), text, the images of the charts (by
    Content-ID) and the attachments. ``eml`` is the MIME message the renderer wrote, without From or To.
    Extension points: none (a value)."""

    name: str
    subject: str
    preheader: str | None
    html: str
    text: str
    images: list[Image]
    attachments: list[Attachment]
    eml: bytes = field(repr=False)

    def to_mime(self, *, sender: str | None = None, to: str | Iterable[str] | None = None, cc: str | Iterable[str] | None = None,
                reply_to: str | None = None) -> EmailMessage:
        """The message as an ``email.message.EmailMessage``, with the addresses given: ``smtplib.SMTP.send_message``
        sends it."""
        message = message_from_bytes(self.eml, policy=policy.default)
        for name, value in (("From", sender), ("To", ", ".join(_recipients(to))), ("Cc", ", ".join(_recipients(cc))), ("Reply-To", reply_to)):
            if value:
                del message[name]
                message[name] = value
        return message  # type: ignore[return-value]

    def to_eml(self, **addresses: Any) -> bytes:
        """The message as the bytes of an .eml file (CRLF lines), with the addresses given (see ``to_mime``)."""
        if not any(addresses.values()):
            return self.eml
        return self.to_mime(**addresses).as_bytes(policy=policy.SMTP)

    def to_graph_message(self, *, to: str | Iterable[str], cc: str | Iterable[str] | None = None, save_to_sent_items: bool = True) -> dict:
        """The JSON body of Microsoft Graph ``POST /users/{id}/sendMail``: the HTML, the images inline by contentId,
        the attachments. Graph takes 3 MB per attachment this way: for larger files, send ``to_eml()`` base64-encoded
        with Content-Type text/plain to the same endpoint."""
        files = [(image.filename, "image/png", image.data, True, image.content_id) for image in self.images]
        files += [(attachment.filename, attachment.type, attachment.data, False, None) for attachment in self.attachments]
        for name, _, data, _, _ in files:
            if len(data) > GRAPH_ATTACHMENT:
                raise ValueError(f"{name} is {len(data)} bytes: Graph sendMail in JSON takes 3 MB per attachment. Send to_eml() instead (MIME).")
        address = lambda value: {"emailAddress": {"address": value}}  # noqa: E731
        message: dict[str, Any] = {
            "subject": self.subject,
            "body": {"contentType": "HTML", "content": self.html},
            "toRecipients": [address(value) for value in _recipients(to)],
            "attachments": [
                {
                    "@odata.type": "#microsoft.graph.fileAttachment",
                    "name": name,
                    "contentType": content_type,
                    "contentBytes": base64.b64encode(data).decode("ascii"),
                    **({"isInline": True, "contentId": content_id} if inline else {}),
                }
                for name, content_type, data, inline, content_id in files
            ],
        }
        if cc:
            message["ccRecipients"] = [address(value) for value in _recipients(cc)]
        return {"message": message, "saveToSentItems": save_to_sent_items}


@dataclass(frozen=True)
class CardOutput:
    """A card for Teams, Slack or Google Chat. ``payload`` is what the host posts: for Teams the message a Workflows
    webhook takes (``card`` is the Adaptive Card alone), for Slack ``{text, blocks}`` (add the channel), for Google
    Chat ``{text, cardsV2}``.
    Extension points: none (a value)."""

    name: str
    kind: str
    card: dict
    payload: dict
    size: int

    def to_json(self) -> str:
        return json.dumps(self.payload, ensure_ascii=False)


@dataclass(frozen=True)
class XlsxOutput:
    """Extension points: none (a value)."""
    name: str
    filename: str
    data: bytes = field(repr=False)
    sheets: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PngOutput:
    """Extension points: none (a value)."""
    name: str
    images: list[Image]


@dataclass(frozen=True)
class RenderResult:
    """What a render gives: ``ok`` (False when an asked output has an error), the files, the report (verdicts,
    sizes, messages), each output by its name (``outputs``; ``email``, ``teams``... by kind), and for the host only,
    ``query_errors``: the exception of each query that failed, by its key (``Artifact.render``; the outputs only
    say "Query failed").
    Extension points: none (a value)."""

    ok: bool
    files: list[File]
    report: dict
    outputs: dict[str, Any]
    query_errors: dict[str, Exception] = field(default_factory=dict, repr=False)

    def file(self, name: str) -> File:
        for one in self.files:
            if one.name == name:
                return one
        raise KeyError(f"No file {name}: {', '.join(one.name for one in self.files)}")

    def write(self, folder: str | os.PathLike) -> list[Path]:
        """Writes every file into ``folder`` (email/ for the images of the email): the paths written."""
        written = []
        root = Path(folder)
        for one in self.files:
            target = root / one.name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(one.data)
            written.append(target)
        return written

    def _kind(self, kind: str) -> Any:
        found = [output for output in self.outputs.values() if getattr(output, "kind", None) == kind or (kind == "email" and isinstance(output, EmailOutput))]
        return found[0] if found else None

    @property
    def email(self) -> EmailOutput | None:
        return self._kind("email")

    @property
    def teams(self) -> CardOutput | None:
        return self._kind("teams")

    @property
    def slack(self) -> CardOutput | None:
        return self._kind("slack")

    @property
    def google_chat(self) -> CardOutput | None:
        return self._kind("google_chat")

    @property
    def messages(self) -> list[dict]:
        return self.report.get("messages", [])

    def send(self, deliveries: Iterable[Any]) -> list[Any]:
        """Sends these outputs, each to its channel (``bi_components.channels``: ``Delivery(output, channel)``, a pair,
        or ``{"output", "channel"}``), in order: one ``DeliveryResult`` per delivery. An output that is missing or a
        channel that fails does not stop the others. The optional brick that sends: stateless, no scheduling."""
        from ..channels import _send_outputs

        return _send_outputs(self, deliveries)


def _bytes(value: str | None) -> bytes:
    return base64.b64decode(value) if value else b""


def _output(name: str, data: dict, files: dict[str, File]) -> Any:
    kind = data.get("kind")
    if kind == "email":
        email_file = files.get("email.eml")
        return EmailOutput(
            name=name,
            subject=data.get("subject", ""),
            preheader=data.get("preheader"),
            html=data.get("html", ""),
            text=data.get("text", ""),
            images=[Image(filename=image["filename"], data=_bytes(image.get("bytes")), alt=image.get("alt", ""), width=image.get("width"), height=image.get("height"), content_id=image.get("contentId")) for image in data.get("images", [])],
            attachments=[Attachment(filename=item["filename"], type=item["type"], data=_bytes(item.get("bytes"))) for item in data.get("attachments", [])],
            eml=email_file.data if email_file else b"",
        )
    if kind in ("teams", "slack", "google_chat"):
        return CardOutput(name=name, kind=kind, card=data["card"], payload=data["payload"], size=data.get("size", 0))
    if kind == "xlsx":
        found = files.get(data["filename"])
        return XlsxOutput(name=name, filename=data["filename"], data=found.data if found else b"", sheets=data.get("sheets", []))
    if kind == "png":
        return PngOutput(name=name, images=[Image(filename=image["filename"], data=_bytes(image.get("bytes")), alt=image.get("alt", ""), width=image.get("width"), height=image.get("height")) for image in data.get("images", [])])
    return data


def _render(html: str, answers: dict, output: str | Iterable[str] | None = None, *, link: str | None = None, link_hosts: Iterable[str] | None = None,
           allow_errors: bool = False, today: date | str | None = None, timezone: str | None = None, lang: str | None = None,
           now: datetime | str | None = None, components: Iterable[str | os.PathLike] = (), note: str | dict | None = None) -> RenderResult:
    """Renders the outputs of a document from the answers of its plan (``Plan.answers``, or the answers file a host
    wrote). ``output``: only this one, or these; all by default. ``link``: the address of "Open the dashboard"; ``link_hosts``: the hosts a link may go to;
    ``allow_errors``: render an output whose queries failed, with "Not available" in their place; ``now``: the
    time of the render (ISO 8601), for files that do not change between two runs."""
    options = {
        "outputs": _asked(output),
        "link": link,
        "linkHosts": list(link_hosts) if link_hosts else None,
        "allowErrors": allow_errors or None,
        "note": note or None,
        "today": _day(today),
        "timezone": timezone,
        "lang": lang,
        "now": now.isoformat() if isinstance(now, datetime) else now,
    }
    result = _call({"command": "render", "html": html, "answers": answers, "options": {key: value for key, value in options.items() if value is not None}}, components)
    files = [File(name=one["name"], type=one["type"], data=_bytes(one.get("data"))) for one in result.get("files", [])]
    by_name = {one.name: one for one in files}
    return RenderResult(
        ok=bool(result.get("ok")),
        files=files,
        report=result.get("report", {}),
        outputs={name: _output(name, data, by_name) for name, data in (result.get("results") or {}).items()},
    )
