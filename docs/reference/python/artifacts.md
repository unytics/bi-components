# Artifacts and stores

`bi_components` (`Artifact`) and `bi_components.store`: a dashboard, its check, and where the dashboards, the conversations and the results of `query_data` are kept. Guides: [Claude and ChatGPT](../../guides/claude-chatgpt.md), [Generative AI](../../guides/generative-ai.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](engines.md#rights) every path takes.

## Artifact { #artifact }

``` python
# bi_components
@dataclass(frozen=True)
class Artifact:
    html: str; title: str = ""; id: str | None = None; version: int | None = None
    author: str | None = None; created_at: str = ""
    metadata: Mapping[str, Any] = {}  # read-only: a copy of the dict given
    owner: str | None = None          # the author of its first version, by default
    def validate(self, engine=None, **options) -> dict  # {"ok", "errors", "warnings"}
    outputs: list  # the output tags it declares
    def plan(self, *, outputs=None, today=None, timezone=None, components=()) -> Plan
    def render(self, engine, *, rights, outputs=None, today=None, timezone=None, link=None,
               link_hosts=None, allow_errors=False, lang=None, now=None, frozen_by=None,
               computed_at=None, components=()) -> RenderResult
```

``` python
artifact = Artifact(html=html)
if artifact.validate(engine, setup="sandbox")["ok"]:
    artifact.render(engine, rights=rights, outputs="email").write("out/")
```

A dashboard: `id`, `version` (from 1), `title`, `html`, `author` (who wrote this version), `owner` (whose artifact it is: the `owner` given to its first version, else its author, kept by every version), `created_at`, `metadata`. A version never changes, but for its `metadata`. A [store](#store) gives it with its `id` and `version`; `Artifact(html=...)` is one not saved, to [validate](#check-a-dashboard-before-you-show-it) or [render](outputs.md#outputs).

`metadata` is read-only, like the rest: `artifact.metadata["status"] = "draft"` raises `TypeError`. A store changes it with `update_metadata(id, version, changes)`; a new artifact takes another dict, `dataclasses.replace(artifact, metadata={**artifact.metadata, "status": "draft"})`. `to_dict()` gives it as a dict.

## Check a dashboard before you show it

A dashboard written by a model, or by a person in a form, is checked before it is shown:

``` python
from bi_components import Artifact, MeasuresEngine

engine = MeasuresEngine("measures.yaml", connection)
result = Artifact(html=html).validate(engine, setup="sandbox")
if not result["ok"]:
    for error in result["errors"]:
        print(error["line"], error["code"], error["message"])
```

For this dashboard, with a file of measures that has `revenue` (synonym `turnover`) and `orders`:

``` html
<score-card measure="turnover"></score-card>
<h2>By country</h2>
<bar-chart measure="revenue" by="country" sort-by="orders"></bar-chart>
```

it prints:

```
1 unknown-measure "turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, orders.
3 refused-query The engine refuses the query of <bar-chart>: Invalid sort_by: orders.
```

It returns `{"ok", "errors", "warnings"}`, each problem a dict with `code`, `line`, `tag`, `attribute` and `message`. It runs in Python, with the standard library: no Node.js, no JavaScript engine.

It says what [`validateDashboard`](../validate.md#validatedashboardhtml-options) says in JavaScript: the same rules, the same codes, the same messages. The rules of each tag and attribute come from the manifest of the components, which the package carries, and the test cases are shared ([`tests/fixtures/validate_dashboard.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/validate_dashboard.json)). Then, because it runs next to the engine, it checks each query the dashboard sends as the page loads, as the server would:

| What | Checked with | The problem |
|---|---|---|
| Every query | `sanitize_spec`: the `limit` (up to `max_limit`), a sort on a column of the query, `bins`, the comparisons the engine knows, its `param-*` values (from `capabilities` or the file of measures) | `refused-query` |
| With `measures=` | The check of its engine: the names, an attribute shown without its dimension, a time series on a file without `time_column` | `refused-query` |
| SQL expressions (`table="..."`), with sqlglot | Each expression read as a syntax tree, as `compile_sql(..., check="ast")` reads it: against `tables` when given, else it must be one valid expression | `invalid-table-query` |

Without sqlglot, the SQL expressions are checked word by word, as in the browser: `pip install "bi-components[sqlglot]"` adds the syntax tree. A query that depends on the viewer (an `*-option` attribute, a filter value) is not guessed. `checks="browser"` gives exactly what the JavaScript validator gives, without these checks.

`Artifact(html=html).validate(engine, **options)` is the one way to check a dashboard. With an engine, it gives what `engine.validation_options()` returns: its capabilities (and, for a file of measures or views, their checks); an option you give wins. Without, `validate(**options)` takes them as arguments:

<div class="py-api" markdown>

| Argument | |
|---|---|
| `setup` | `"page"`, `"backend"` or `"sandbox"`. With `"sandbox"`, what a sandboxed frame refuses is reported. |
| `measures` | A [file of measures](../measures-file.md): a `Measures`, its JSON or its path. Gives the names, the capabilities and the checks of its engine. |
| `dictionary` | Or the names alone: `{"measures", "dimensions", "attributes", "synonyms"}`. |
| `capabilities` | Or what your engine answers to `{"mode": "capabilities"}`: its modes, comparisons, params, names and tables. |
| `tables`, `date_columns` | `{table: [columns]}` for the SQL expressions, `{table: column}` for their date column. |
| `checks` | `"engine"` (the default) or `"browser"`. |
| `max_limit` | The biggest `limit` your engine accepts, as given to `sanitize_spec` (10000). |
| `frozen_only`, `figures` | Every component reads a result of `query_data` and no filter (a visual of a conversation); a figure typed in the text of a `<bi-markdown>` is a warning. |
| `components` | [Components of your own](../define.md#the-validator-and-the-reference): the file `bi-components manifest --components` writes (its path, its text or its dict), checked as those of the library. |

</div>

The [MCP tools](conversation.md#mcp) use it: `show_dashboard` and `save_artifact` refuse a dashboard with problems, and the model reads them and corrects it.

## Keep artifacts and conversations { #store }
An application that saves the dashboards of a model, and the conversations that wrote them, keeps both with `bi_components.store`: a base class each, `ArtifactStore` and `ConversationStore`, and their implementations in a folder and in memory (`MemoryArtifactStore`, `MemoryConversationStore`: tests, demos).

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-store.svg"
<figcaption>An artifact keeps every version; a conversation cites the versions it showed.</figcaption>
</figure>

```python
from bi_components import Artifact, Conversation, FileSystemArtifactStore, FileSystemConversationStore

artifacts = FileSystemArtifactStore("data/artifacts")
saved = artifacts.save(Artifact(html=html, title="Sales", author="ana"))                # version 1, a new id, owned by ana
artifacts.save(Artifact(html=html2, title="Sales", author="bob", id=saved.id))         # version 2, by bob, still ana's

conversations = FileSystemConversationStore("data/conversations")
conversation = Conversation(title="Sales")
conversation.add_message({"role": "user", "content": "How are sales?"})
conversation.add_artifact(saved)                                    # {"id", "version"}
conversations.save(conversation)
```

### ArtifactStore { #artifactstore }

``` python
# bi_components; FileSystemArtifactStore(root, *, limit=None), MemoryArtifactStore(*, limit=None)
class ArtifactStore:
    def save(self, artifact: Artifact, *, expected_version=None) -> Artifact   # Conflict: another one is the latest
    def get(self, artifact_id, version=None) -> Artifact | None
    def versions(self, artifact_id) -> list[Artifact]
    def history(self, artifact_id) -> list[dict]                  # [{"version", "author", "created_at"}], the first first
    def summary(self, artifact_id) -> ArtifactSummary | None
    def list(self, *, limit=None, cursor=None, owner=None) -> Page[ArtifactSummary]
    def update_metadata(self, artifact_id, version, changes) -> Artifact   # NotFound: no such version
    def delete(self, artifact_id) -> bool
    # the extension points: read_version, version_numbers, write_version, summaries, set_summary, remove;
    # read_sharing, write_sharing, writable(id); new_id() and now(), for fixed ids and times
```

<div class="py-sig" markdown>

| | |
|---|---|
| `save(artifact)` | Saves an `Artifact` (its `html`, `title`, `author`, `metadata`) as a new version of `artifact.id` (its first if it has none), or as a new artifact under a random id when `id` is `None`; returns it saved, with its `id`, `version`, `created_at` and `owner` (that of its first version). Its `metadata` records `library_version`, the version of the library of the package, unless you give one. With `expected_version`, the version your page was written from, nothing is saved when another one is the latest: [`Conflict`](errors.md), with its `version`, `author` and `created_at`. |
| `get(id, version=None)`, `versions(id)`, `delete(id)` | The latest or one version, every version, and deletion. |
| `list(*, limit=None, cursor=None, owner=None)` | A summary of each artifact (with `owner`: only theirs), the most recently saved first, without its HTML: an `ArtifactSummary` (`id`, `title`, `version` and `author` of its latest version, `owner`, `created_at` of its first version, `updated_at` of its latest, `metadata`, `outline` and `outputs` of its latest version, `shares`, and `actions`: what a person may do with it, set by [`ArtifactAccess`](#policy) and empty from the store). `outline` draws its layout in a few rows of kinds, `[["kpi", "kpi"], ["line"]]` (at most 4 rows of 4: `kpi`, `line`, `bar`, `pie`, `scatter`, `table`, `text`; the same as [`artifactOutline`](../generative-ai.md#createchat-cards) of the page), computed once when it is saved; `outputs` the outputs it declares (`email`, `teams`, `slack`, `google_chat`, `xlsx`, `png`). A summary saved by an older version is computed again from the file. `metadata["label"]`, when you write one ("Certified"), is shown as it is. `get()` reads the HTML. |
| `update_metadata(id, version, changes)` | A status, a pull request, a review: merged into the `metadata` of a version (a key set to `None` is removed). Raises `NotFound` when there is no such version. |

</div>

### Policy: who may do what { #policy }

``` python
# bi_components
class Policy:                              # Caller(policy=MyPolicy()); every method has a default
    artifact_levels = (Level("edit", "Editor", ("view", "edit", "restore", "send")), Level("read", "Reader", ("view",)))
    skill_levels = (Level("edit", "Editor", ("view", "edit")), Level("read", "Reader", ("view",)))
    def actions(self, person: Caller, obj) -> Iterable[str]
    def validate_share(self, person, obj, principal, level) -> None     # raise Invalid; level None: a transfer
    def validate_save(self, person, current, draft) -> None             # raise Forbidden
    destination_levels = (Level("use", "User", ("use",)),)
    def may_add_destination(self, person) -> bool                       # by default, whoever is signed in
    def destination_kinds(self, person) -> Iterable[str]                # the channels one may add: teams, slack, google_chat by default
    def validate_destination(self, person, kind, url) -> None           # raise Invalid
    def validate_recipients(self, person, emails) -> None               # raise Invalid; the addresses typed by a person
    def check_quota(self, person, action, count) -> None                # "send", "test", "schedule" (a new one), "scheduled_send"
    def schedule_time_step(self, person) -> int                         # minutes, a divisor of 60: that of your scheduler; 1 by default
    def chat_quota(self, person) -> Quota | Iterable[Quota] | None      # before each question: conversation.md#quota
    def directory(self, person, query) -> list[dict]                    # [{"id", "label", "kind": "user" | "group"}]

class ArtifactAccess:                      # ArtifactAccess(caller): the artifacts as this person sees them
    def list(self, *, limit=None, cursor=None, output=None, destination=None) -> Page[ArtifactSummary]
    def get(self, artifact_id, version=None) -> Artifact
    def summary(self, artifact_id) -> ArtifactSummary                   # with its actions
    def history(self, artifact_id) -> list[dict]
    def save(self, artifact, *, expected_version=None) -> Artifact
    def restore(self, artifact_id, version, *, expected_version=None) -> Artifact
    def delete(self, artifact_id) -> bool
    def sharing(self, artifact_id) -> Sharing                           # owner, shares
    def share(self, artifact_id, principal, level) -> Sharing
    def unshare(self, artifact_id, principal) -> Sharing
    def transfer(self, artifact_id, owner) -> Sharing
```

``` python
class CompanyPolicy(Policy):
    artifact_levels = (Level("edit", "Can edit", ("view", "edit", "restore")), Level("read", "Can read", ("view",)))

    def actions(self, person, obj):
        return self.every(obj) if "admins" in person.groups else super().actions(person, obj)

    def validate_share(self, person, obj, principal, level):
        if not principal.endswith("@example.com") and principal not in GROUPS:
            raise Invalid("This person cannot open the application")

Caller(rights=rights, user="ana@example.com", groups=("sales",), policy=CompanyPolicy(), artifacts=shared_store)
```

The library does the mechanism, the host decides. An artifact or a [skill](skills.md) has one owner, who saved it first, and shares: a `principal` (the `user` of a person or one of their `groups`) at a level. The policy answers what a person may do with it, among `view`, `edit`, `restore`, `send`, `manage_schedules`, `email_list`, `delete`, `share` and `transfer` for an artifact, and `view`, `edit`, `delete`, `share` and `transfer` for a skill. By default, the owner may do everything, a person it is shared with what their level says, and nobody else anything. An object with no owner, saved with nobody signed in, is everyone's to change.

- **Everything goes through it**: the tools `save_artifact`, `get_skill` and `save_skill`, and the [routes](conversation.md#routes) of the chat kit. Use `ArtifactAccess(caller)` and `SkillAccess(caller)` in the pages and the routes of yours. Without `view`, an object does not exist for the person (`NotFound`); another missing action raises `Forbidden`. The primitives of a store check nothing.
- **What cannot be done is not offered**: `share` and `transfer` need a store that keeps the sharing, `edit`, `restore`, `delete`, `share` and `transfer` one that can be written there (`writable(id)`), whatever the policy answers.
- **`send`** sends an artifact with the rights of the person, now or by [schedules](#schedules) of theirs: give it to the readers too if they may. Without `Caller.schedules`, it only sends now. **`manage_schedules`** (the owner, by default) sees the schedules of everyone, suspends and deletes them, and sends nothing.
- **`list` filters**: `output="teams"`, the artifacts with that output; `destination=id`, those one of its [schedules](#schedules) goes to.
- **The levels are yours**: their ids, their labels in your language, their actions. A share at a level you no longer declare gives nothing.
- **A refusal is a message**: raise `Invalid` or `Forbidden` with the text to show; the page writes it under the field.
- **A transfer** makes someone else the owner of every version; the former owner keeps the first level.
- **The directory** completes what the person types, and gives the name shown for a group or a person, read on the server.
- A page that shows what someone else sees gives the caller of that person; remove the actions it must not offer in `actions`.

### Destinations and sends { #destinations }

``` python
# bi_components
class DestinationStore:                    # FileSystemDestinationStore(root, *, vault), MemoryDestinationStore()
    def list(self) -> list[Destination]                                 # never with its secret
    def get(self, destination_id) -> Destination | None
    def add(self, name, kind, url, *, owner) -> Destination             # kind: teams, slack, google_chat
    def update(self, destination_id, *, name=None, url=None) -> Destination
    def delete(self, destination_id) -> bool
    def get_secret(self, destination_id) -> str                         # the address, for a send
Destination: id, name, kind, address (masked), owner, created_at, shares, actions
PersonalDestination(id, name, channel=None, kind="", address="", off=None)
FernetVault(key)                           # or yours: seal(text) -> text, open(sealed) -> text

DestinationAccess(caller)                  # as this person sees them: list, add, update, delete, share, unshare, transfer, test
send_artifact(person, engine, artifact_id, deliveries, *, version=None, **render_options) -> list[SendRecord]

class SendLog:                             # FileSystemSendLog(root), MemorySendLog()
    def write(self, record: SendRecord) -> None
    def list(self, artifact_id, *, limit=50) -> list[SendRecord]        # the most recent first
SendRecord: at, action, person, rights_of, artifact, version, title, output, destination, destination_name, kind, ok, message
```

``` python
destinations = FileSystemDestinationStore("data/destinations", vault=FernetVault(os.environ["DESTINATIONS_KEY"]))
sends = FileSystemSendLog("data/sends")

class CompanyPolicy(Policy):
    def validate_destination(self, person, kind, url):
        if kind == "teams" and TENANT not in url:
            raise Invalid("This webhook is not of our company")

    def check_quota(self, person, action, count):
        if sent_today(person.user) + count > 20:
            raise QuotaExceeded("You sent your 20 sends of the day")

def caller(request):
    user = request.user
    mail = SmtpEmail("smtp.example.com", "bi@example.com", user.email)
    return Caller(rights=rights_of(user), user=user.email, artifacts=artifacts, policy=CompanyPolicy(), destinations=destinations,
                  personal_destinations=[PersonalDestination("email", "My email", mail, address=user.email)], sends=sends)
```

A dashboard goes from the page to a channel of [`bi_components.channels`](outputs.md#channels), sent by your server. The [chat kit](../generative-ai.md#createchat) has the windows: **Schedule** in the frame of a dashboard (**Send** without `Caller.schedules`), **Destinations** in the sidebar or by `chat.openDestinations()` from a menu of yours.

- **A destination** is a webhook with an owner and shares, as an artifact: `use`, `edit`, `delete`, `share` and `transfer`. Give one store to everyone: the policy decides who sees what.
- **The address is a secret**: whoever has it posts to the channel. The vault seals it, `get_secret` reads it on the server for a send, and nothing gives it back: no route, no message, no log, not to its owner either.
- **A personal destination** is given by the host to each person, always there, never shared. Its `channel` is one made for them, a `Channel` of yours (`send(output)` answers a `SendResult`), or a function that makes it, called for a send only. `off` says why nothing can be sent to it.
- **A send** renders the artifact once, with the rights of the person who sends, then posts each output to its destination: `[{"output": "teams", "destination": id}]`. A channel takes its own card; an email takes the email, the Excel file and the images. What is refused is refused before anything is rendered; an output that cannot be rendered is not sent, and does not stop the others.
- **It says who sent it**, first, in the language of the render: "Sent by ana@example.com", "Scheduled by ...", and ", figures read with the rights of ..." when `Caller.rights_of` names someone else than `user`. Your own text: `note="..."` in `render_options`; none: `note=""`.
- **The log**, shown to each person for their own sends, and whole with `manage_schedules`, keeps each send once done, the refusals of a channel too, by the name of the destination.
- **An email to a list of addresses**, for whoever has the action `email_list` (the owner, by default): `Caller(email_list=lambda emails: SmtpEmail("smtp.example.com", "bi@example.com", emails))` makes the channel, `Policy.validate_recipients` refuses an address, and `Policy.directory` completes what is typed. Its delivery is `{"output": "email", "emails": ["ana@example.com"]}`, 50 addresses at most. The log says how many, not which. The page has one field for them, with the address of the person first: that of their personal destination of kind `email`, when `address` holds it whole.
- Without a store, a personal destination and `email_list`, the page shows nothing of this.

### Schedules { #schedules }

``` python
# bi_components
class ScheduleStore:                       # FileSystemScheduleStore(root), MemoryScheduleStore()
    def list(self, artifact_id=None) -> list[Schedule]
    def get(self, schedule_id) -> Schedule | None
    def save(self, schedule) -> Schedule
    def delete(self, schedule_id) -> bool
    def due(self, now=None) -> list[Schedule]
    # the extension points: read, ids, write, remove, record(id, last), claim(id, occurrence) -> bool
Schedule: id, artifact, version, author, deliveries, every ("day", "week", "month"), weekdays (1 Monday to 7), day (1 to 28), time, timezone, on, suspended_by, last
    def cron(self) -> tuple[str, str]      # ("0 8 * * 1,3", "Europe/Paris")
    def next(self, now=None), def due(self, now=None) -> str | None     # an occurrence, in UTC

ScheduleAccess(caller)                     # as this person sees them: list, get, save, turn, delete, actions(schedule)
run_due_schedules(engine, schedules, caller_of, *, now=None, render_options=None) -> list[ScheduleRun]    # schedule, sends, error
run_schedule(schedule_id, engine, schedules, caller_of, *, now=None, render_options=None) -> list[SendRecord]
```

``` python
schedules = FileSystemScheduleStore("data/schedules")        # Caller(..., schedules=schedules)

def caller_of(schedule):                                     # its author, as they are now
    user = directory.get(schedule.author)
    if user is None:
        raise NotFound("this person has left")
    return caller_for(user)                                  # the Caller your routes make for them

for run in run_due_schedules(engine, schedules, caller_of):  # every 5 minutes: cron, Cloud Scheduler
    if run.error:
        alert(run.schedule.id, run.error.code, str(run.error))
```

**Schedule**, in the frame of a dashboard, lists the schedules of the person and adds one: when, in which time zone, what goes where. Each recipient has its row: the addresses of an email, or a destination, added there too; **Send now**, on a row, sends to it at once, saved or not. The library keeps them and sends; your scheduler calls it.

- **Theirs only**: whoever may `send` the artifact makes schedules, sees and changes theirs. `manage_schedules` sees them all, suspends one (`suspended_by` says who) or deletes it, and never changes it.
- **The version** it sends: one of them (`version`), or the latest at each run (`None`), whoever writes it. An editor who is among the recipients may then write a version with figures they may not see, sent with the rights of the author: the page proposes the latest for oneself, a given version for others, and says so.
- **With the rights of the author**, as they are at each run: `caller_of(schedule)` returns their `Caller`, with the same stores and policy as a request.
- **Once**: `claim(id, occurrence)` takes an occurrence before it is sent, by a conditional write (`INSERT` on a unique key, an object created only if it is absent). Two schedulers never send it twice; a run cut in the middle is not sent again.
- **Late**: an occurrence missed for more than 24 hours is not sent.
- **What fails** is a [`ScheduleError`](errors.md), raised by `run_schedule` once the other outputs are sent. It is kept in `Schedule.last`, which the page shows.
- **A scheduler per schedule** instead: `cron()` gives its expression and time zone; the job calls `run_schedule`. Override `write` and `remove` of the store to make and delete the job.
- `check_quota` is asked for `"schedule"` when one is made, and `"scheduled_send"` at each run.
- The time zones are those of the system: on a server without them (Windows, a slim image), install `tzdata`.

A store of yours writes `read(id)`, `ids()`, `write(destination, secret)`, `remove(id)` and `get_secret(id)`, and to share them `read_sharing(id)` and `write_sharing(id, sharing)`. `Destination.to_dict()` and `SendRecord.to_dict()` carry `contract`.

### Conversation, ConversationStore { #conversationstore }

``` python
# bi_components
@dataclass
class Conversation:
    id: str; title: str; messages: list[dict]; artifacts: list[dict]; metadata: dict; history: list[dict]; model: str | None
    def add_message(self, message) -> dict
    def add_artifact(self, artifact) -> None           # {"id", "version"}
class ConversationStore:  # FileSystemConversationStore(root), MemoryConversationStore()
    def save(self, conversation) -> Conversation
    def get(self, conversation_id) -> Conversation | None
    def list(self, *, limit=None, cursor=None) -> Page[ConversationSummary]
    def delete(self, conversation_id) -> bool
    # the extension points: read, write, summaries, remove; now(), for fixed times
```

A `Conversation` has `id`, `title`, `messages` (JSON objects with a `role`, in the format of your model), `artifacts` (`{"id", "version"}`), `metadata` (a small JSON object of your application, saved as it is and given with it in the list too: the kit keeps there the `metadata` a host gives a conversation, [at most 16 KB](conversation.md#routes)), `history` (what the model reads to go on: the `history` of the last `Turn`), `model` (the name of the model chosen, or `None`), `created_at`, `updated_at`. It is saved with `"contract": 2` (`to_dict()`), and read again only with it: `from_dict()`, and so `get()`, raise `Invalid` for a conversation of another contract, or of none, saved by another version of BI Components, or saved before 1.34 without `history` (its `metadata` held the history and the model), with what to do. `ConversationStore.list()` gives a `ConversationSummary` of each, the most recently saved first, without its messages: `id`, `title`, `created_at`, `updated_at`, `message_count`, `artifacts`, `metadata`.

### Pages of a list { #page }

`list()` answers a `Page`: a list, and `next_cursor`, which gives the next page (`None` on the last one).

```python
page = artifacts.list(limit=20, owner="ana")        # the artifacts of ana
while page:
    for summary in page:
        print(summary.id, summary.title, summary.version)
    page = artifacts.list(limit=20, owner="ana", cursor=page.next_cursor) if page.next_cursor else []
```

In the folder, an artifact is a folder of JSON files, one per version (`<id>/1.json`), and a conversation one JSON file (`<id>.json`); `.index.json` holds the summaries, so `list()` reads one file, not every one. It is replaced at once after each save, update and deletion, and rebuilt from the files when it is missing; after copying files into the folder yourself, call `rebuild_index()`. A version is written in a temporary file, then linked to its number only if no other writer took it: two processes that save at once get two versions, and no reader sees half a file. An id is opaque: 1 to 128 lowercase letters, digits, `.`, `-` and `_`, starting with a letter or a digit and not ending with `.`, so never a path (no `/`): anything else raises [`Invalid`](errors.md) (a `ValueError`). `FileSystemArtifactStore(root, limit=500)` keeps the 500 artifacts saved last (no limit by default). The methods are synchronous: call them from a thread in an async server.

### ResultStore { #resultstore }

``` python
# bi_components; MemoryResultStore() by default
class ResultStore:
    def save(self, name, spec, result, *, rights_key) -> None  # PermissionError: kept for another key
    def get(self, name, *, rights_key) -> dict | None          # None for another key
    def spec(self, name) -> dict | None
```

``` python
create_mcp_server(engine, caller=caller, results=MyRedisResults())  # shared by the instances of a server
```

The results of `query_data`, kept with the key of the rights they were computed with (`rights_key`, a text: [`engine.rights_key(rights)`](engines.md#rights)): `results` of [`create_mcp_server`](conversation.md#mcp). A store never receives the rights themselves, so it never serializes an identity.

### Write a storage { #write-a-storage }

Another storage, a database or object storage, is a subclass that writes a few primitives, the extension points of its class, and the base class does the rest (new ids, version numbers, `created_at`, `library_version`, the order of `list`, pagination, `limit`):

| Class | The primitives a subclass writes |
|---|---|
| `ArtifactStore` | `read_version(id, version)`, `version_numbers(id)`, `write_version(artifact, *, replace=False)` (False when that version is taken), `summaries()` (`(order, summary)` pairs), `set_summary(id, summary, *, keep_order=False)` and `remove(id)`; to share them, `read_sharing(id)` (a `Sharing`, or `None`) and `write_sharing(id, sharing)`; `writable(id)`, for a storage with a read-only part |
| `ConversationStore` | `read(id)`, `write(conversation)`, `summaries()` and `remove(id)` |
| `ResultStore` | `save(name, spec, result, *, rights_key)` (raises `PermissionError` when `name` is kept for another key), `get(name, *, rights_key)` (None for another key) and `spec(name)`; keep `rights_key` with the result and compare it as a text |

A storage keeps, it decides nothing: what each person sees and does is decided by the [policy](#policy) of the `Caller`, so one store serves everyone. A store without `read_sharing` and `write_sharing` works, and nothing in it can be shared. `Sharing.to_dict()` and `Sharing.from_dict()` write and read it, with its `contract`.

Two more extension points give fixed ids and times, for tests and recordings: `new_id()` (the id of a new artifact, 16 random hexadecimal digits) and `now()` (the time of a save, `2026-12-13T09:30:00Z`) on `ArtifactStore`, `now()` on `ConversationStore`; `create_mcp_server(clock=...)` gives the time of a result of `query_data`. [`record.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/record.py) of the example server records its conversations with them.

The [Datastore store](https://github.com/unytics/bi-components/blob/main/docs/examples/server/cloud_store.py) of the example server is one, written with the public API only. The example server keeps the artifacts of `save_artifact` and the conversations of the playground with them ([`stores.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/stores.py)).
