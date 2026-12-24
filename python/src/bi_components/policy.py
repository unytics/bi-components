"""Who may do what: `Policy`, the one class where the host writes its rules, and the stores read through it.

    class Rules(Policy):
        artifact_levels = (Level("edit", "Editor", ("view", "edit", "restore")), Level("read", "Reader", ("view",)))

        def actions(self, person, obj):                       # an admin of everything, without being in the shares
            return self.every(obj) if "admins" in person.groups else super().actions(person, obj)

        def validate_share(self, person, obj, principal, level):
            if not principal.endswith("@example.com"):
                raise Invalid("Only people of the company")

    Caller(rights=..., user="ana@example.com", groups=("sales",), artifacts=store, policy=Rules())

The library gives the buttons, the routes, the storage and the names of the actions; the policy decides. A summary
carries its `actions`: a page shows the button of an action it holds, and the route asks the policy again.

The stores only keep: a route or a tool never calls them directly, it reads them as a person, with `ArtifactAccess`
and `SkillAccess`. A tool of the host does the same: `ArtifactAccess(caller).get(artifact_id)`.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any, Iterable

from .errors import Forbidden, Invalid, NotFound

if TYPE_CHECKING:
    from .caller import Caller
    from .skills import Skill
    from .store import Artifact, Page, Sharing
    from .usage import Quota

__all__ = ["ArtifactAccess", "Level", "Policy", "SkillAccess"]

# What may be done, by kind of object: the words between the page, the routes and the policy
ARTIFACT_ACTIONS = ("view", "edit", "restore", "send", "email_list", "manage_schedules", "delete", "share", "transfer")
SKILL_ACTIONS = ("view", "edit", "delete", "share", "transfer")
DESTINATION_ACTIONS = ("use", "edit", "delete", "share", "transfer")
MAX_PRINCIPAL = 200


def _no_schedule(actions: Iterable[str]) -> None:
    if "schedule" in actions:
        raise ValueError('There is no "schedule" action: "send" sends an artifact, now or by a schedule of theirs; "manage_schedules" sees, '
                         "suspends and deletes those of the others. Who sends without scheduling has a Caller without schedules")


@dataclass(frozen=True)
class Level:
    """A level of sharing: its `id` (kept with each share), its `label` (what the page shows) and the `actions` it
    gives in the reference policy. Extension points: none (a value)."""

    id: str
    label: str
    actions: tuple[str, ...] = ("view",)

    def __post_init__(self) -> None:
        _no_schedule(self.actions)


class Policy:
    """What a person may do, one method per decision, each with a default: one owner, and the people and groups the
    object is shared with, at a level. Subclass it and override what differs.

    `person` is the `Caller`: its `user`, its `groups`, its `context` (never a request: a schedule has none).
    `send` on an artifact: now, or by a schedule of theirs. `manage_schedules`: see every schedule of it, suspend and delete them.
    `obj` is the summary of the object (`ArtifactSummary`, `SkillSummary`, `Destination`): its `owner`, its `shares`, its `metadata`.
    Extension points: `artifact_levels`, `skill_levels`, `destination_levels`, and every method."""

    artifact_levels: tuple[Level, ...] = (Level("edit", "Editor", ("view", "edit", "restore", "send")), Level("read", "Reader", ("view",)))
    skill_levels: tuple[Level, ...] = (Level("edit", "Editor", ("view", "edit")), Level("read", "Reader", ("view",)))
    destination_levels: tuple[Level, ...] = (Level("use", "User", ("use",)),)

    def levels(self, obj: Any) -> tuple[Level, ...]:
        """The levels `obj` can be shared at, the first the highest (what a former owner keeps). (): no sharing."""
        return {"skill": self.skill_levels, "destination": self.destination_levels}.get(_kind_of(obj), self.artifact_levels)

    @staticmethod
    def every(obj: Any) -> tuple[str, ...]:
        """Every action there is on an object of this kind."""
        return {"skill": SKILL_ACTIONS, "destination": DESTINATION_ACTIONS}.get(_kind_of(obj), ARTIFACT_ACTIONS)

    def actions(self, person: Caller, obj: Any) -> tuple[str, ...]:
        """What `person` may do with `obj`; without `view` (for a destination, without any), it does not exist for them. By default: everything for its
        owner, the actions of its levels for whoever it is shared with, nothing for the others. An object without an
        owner (saved with nobody signed in) belongs to whoever the store gives it to; it is not shared."""
        if obj.owner is None:
            return tuple(action for action in self.every(obj) if action not in ("share", "transfer"))
        if person.user is not None and obj.owner == person.user:
            return self.every(obj)
        held = {share.level for share in obj.shares if share.principal in person.principals}
        given = {action for level in self.levels(obj) if level.id in held for action in level.actions}
        return tuple(action for action in self.every(obj) if action in given) + tuple(sorted(given - set(self.every(obj))))

    def validate_share(self, person: Caller, obj: Any, principal: str, level: str | None) -> None:
        """Refuses a share with `principal` (an email, a group: a text the library never reads) at `level`, or a
        transfer to them (`level` None): raise `Invalid` with a message, shown under the field."""

    def validate_save(self, person: Caller, current: Any, draft: Any) -> None:
        """Refuses to save `draft` (an `Artifact` or a `Skill`) as a new version of `current` (its summary; None: a new
        object): raise `Forbidden` or `Invalid` with a message, shown to the person or to the model."""

    def may_add_destination(self, person: Caller) -> bool:
        """Whether `person` may add a destination, theirs. By default, whoever is signed in."""
        return person.user is not None

    def destination_kinds(self, person: Caller) -> Iterable[str]:
        """The channels `person` may add a destination of: the choices of the window, checked again when one is added or
        its address changed. By default, every channel: teams, slack, google_chat."""
        return ("teams", "slack", "google_chat")

    def validate_destination(self, person: Caller, kind: str, url: str) -> None:
        """Refuses the address of a webhook (`kind`: teams, slack, google_chat; `url`, checked already to be one of that
        channel): raise `Invalid` with a message, shown under the field ("This webhook is not of our company")."""

    def validate_recipients(self, person: Caller, emails: list[str]) -> None:
        """Refuses a list of email addresses, checked already to be some (`email_list`), when it is given and before each
        send: raise `Invalid` with a message ("Only addresses of the company")."""

    def check_quota(self, person: Caller, action: str, count: int) -> None:
        """Refuses `count` more sends (`action` "send"), samples to a destination ("test"), new schedules ("schedule") or sends of a schedule
        ("scheduled_send"), before anything is rendered: raise `QuotaExceeded` with a message, shown to the person. The log of the host (`Caller.sends`) says what was sent."""

    def schedule_time_step(self, person: Caller) -> int:
        """The step of the time of a schedule, in minutes, a divisor of 60: that of your scheduler (5 when
        `run_due_schedules` runs every 5 minutes). The field of the window goes by it, and saving a schedule checks it. 1 by default."""
        return 1

    def chat_quota(self, person: Caller) -> Quota | Iterable[Quota] | None:
        """What `person` may ask the model: `Quota(used, limit, resets_at)`, in the unit you count, or several, each with
        its `label` (a day and a month); None, the default: no quota. Called before each question, refused when nothing is left (never in the middle of an answer), and by the
        page, which shows the percentages: make it fast. The log of the host (`Caller.usage`) says what was consumed."""
        return None

    def directory(self, person: Caller, query: str) -> list[dict] | None:
        """The people and groups whose name matches `query`: `[{"id", "label", "kind"}]`, `kind` "user" or "group"
        (`id`: the `principal` of a share). None (the default): no directory, the page has a plain field."""
        return None


def _kind_of(obj: Any) -> str:
    from .destinations import Destination
    from .skills import Skill, SkillSummary

    return "skill" if isinstance(obj, (Skill, SkillSummary)) else "destination" if isinstance(obj, Destination) else "artifact"


class _Access:
    """What the two have in common: the summary of an object with its actions, and its sharing."""

    what = ""
    seen: str | None = "view"   # the action that shows it; None: any
    readable = ("view",)        # what may be done where the store cannot be written

    def __init__(self, person: Caller, store: Any):
        if store is None:
            raise NotFound(f"No {self.what} is kept here for this person")
        self.person, self.store, self.policy = person, store, person.policy

    def actions(self, summary: Any) -> tuple[str, ...]:
        """What the person may do with it: what the policy gives, less what the store cannot do."""
        given = tuple(self.policy.actions(self.person, summary))
        if not self.store.writable(summary.id):
            return tuple(action for action in given if action in self.readable)
        if not self.store.shareable or not self.policy.levels(summary):
            return tuple(action for action in given if action not in ("share", "transfer"))
        return given

    def _seen(self, summaries: Iterable[Any]) -> list[Any]:
        return [replace(summary, actions=actions) for summary, actions in ((one, self.actions(one)) for one in summaries) if (self.seen in actions if self.seen else actions)]

    def summary(self, object_id: str, action: str | None = None) -> Any:
        """Its summary with its `actions`. Raises `NotFound` when there is none for this person, `Forbidden` when they
        may not do `action`."""
        found = self._seen(filter(None, [self.store.summary(object_id)]))
        if not found:
            raise NotFound(f"No such {self.what}")
        if action is not None and action not in found[0].actions:
            raise Forbidden(f"You may not {action} this {self.what}" if self.store.writable(object_id) else f"This {self.what} is read-only")
        return found[0]

    def delete(self, object_id: str) -> bool:
        """Deletes it (`delete`)."""
        self.summary(object_id, "delete")
        return self.store.delete(object_id)

    def sharing(self, object_id: str) -> Sharing:
        """Its owner and its shares, for whoever may change them (`share`)."""
        self.summary(object_id, "share")
        return self.store.sharing(object_id)

    def _principal(self, principal: Any) -> tuple[str, dict]:
        """A principal, and what the directory says of it (its label, its kind), never what the page says."""
        text = principal.strip() if isinstance(principal, str) else ""
        if not text or len(text) > MAX_PRINCIPAL:
            raise Invalid("Who? An email or a group")
        known = next((entry for entry in self.policy.directory(self.person, text) or [] if entry.get("id") == text), {})
        return text, known

    def share(self, object_id: str, principal: str, level: str) -> Sharing:
        """Shares it with `principal` at `level` (`share`); shared already, their level changes."""
        from .store import Share

        summary = self.summary(object_id, "share")
        if level not in {one.id for one in self.policy.levels(summary)}:
            raise Invalid(f"The levels are {', '.join(one.id for one in self.policy.levels(summary))}")
        principal, known = self._principal(principal)
        if principal == summary.owner:
            raise Invalid(f"{principal} is the owner")
        self.policy.validate_share(self.person, summary, principal, level)
        share = Share(principal, level, label=str(known.get("label") or ""), kind=str(known.get("kind") or ""))
        return self.store.change_sharing(object_id, lambda sharing: replace(sharing, shares=(*sharing.without(principal), share)))

    def unshare(self, object_id: str, principal: str) -> Sharing:
        """Stops sharing it with `principal` (`share`)."""
        self.summary(object_id, "share")
        return self.store.change_sharing(object_id, lambda sharing: replace(sharing, shares=sharing.without(principal)))

    def transfer(self, object_id: str, owner: str) -> Sharing:
        """Gives it to another owner (`transfer`), a person: the former one keeps the first level."""
        from .store import Share

        summary = self.summary(object_id, "transfer")
        owner, known = self._principal(owner)
        if known.get("kind") == "group":
            raise Invalid("The owner is a person, not a group")
        if owner == summary.owner:
            raise Invalid(f"{owner} is the owner already")
        self.policy.validate_share(self.person, summary, owner, None)
        first = self.policy.levels(summary)[0].id

        def given(sharing: Sharing) -> Sharing:
            kept = tuple(share for share in sharing.without(owner) if share.principal != sharing.owner)
            return replace(sharing, owner=owner, shares=kept if sharing.owner is None else (Share(sharing.owner, first, kind="user"), *kept))

        return self.store.change_sharing(object_id, given)


class ArtifactAccess(_Access):
    """The artifacts of `caller.artifacts` as that person sees them: `ArtifactAccess(caller)`. Each method asks
    `caller.policy` first, and raises `NotFound` (nothing for this person), `Forbidden`, `Invalid` or `Conflict`.
    Extension points: none (the policy is)."""

    what = "artifact"
    readable = ("view", "send", "email_list", "manage_schedules")

    def __init__(self, person: Caller):
        super().__init__(person, person.artifacts)

    def actions(self, summary: Any) -> tuple[str, ...]:
        """As for any object; `send` and `email_list` only for a page that has outputs, and a person who has where to send
        them (and a channel for a list of addresses); `manage_schedules` with outputs and a store of schedules."""
        given, person, less = super().actions(summary), self.person, set()
        _no_schedule(given)
        if person.email_list is None:
            less.add("email_list")
        if person.schedules is None or person.user is None:
            less.add("manage_schedules")
        somewhere = person.destinations is not None or person.personal_destinations or "email_list" in {*given} - less
        if not summary.outputs or not somewhere:
            less.update(("send", "email_list"))
        if not summary.outputs:
            less.add("manage_schedules")
        return tuple(action for action in given if action not in less)

    def list(self, *, limit: int | None = None, cursor: str | None = None, owner: str | None = None, output: str | None = None,
             destination: str | None = None) -> Page:
        """The summaries of what they may view, each with its `actions` (`ArtifactStore.list`). `output`: those with an
        output of this kind (email, teams, slack, google_chat, xlsx, png); `destination`: those a schedule sends to this
        destination of theirs."""
        sent = self._sent_to(destination) if destination is not None else None

        def seen(summaries: Iterable[Any]) -> list[Any]:
            return [one for one in self._seen(summaries) if (output is None or output in one.outputs) and (sent is None or one.id in sent)]

        return self.store.list(limit=limit, cursor=cursor, owner=owner, seen=seen)

    def _sent_to(self, destination_id: str) -> set[str]:
        from .destinations import DestinationAccess

        access = DestinationAccess(self.person)
        access.summary(destination_id)
        personal = access.is_personal(destination_id)
        return {schedule.artifact for schedule in (self.person.schedules.list() if self.person.schedules is not None else ()) for one in schedule.deliveries
                if one.get("destination") == destination_id and bool(one.get("personal")) == personal and (not personal or schedule.author == self.person.user)}

    def delete(self, artifact_id: str) -> bool:
        """Deletes it with its schedules (`delete`)."""
        found = super().delete(artifact_id)
        for schedule in self.person.schedules.list(artifact_id) if self.person.schedules is not None else ():
            self.person.schedules.delete(schedule.id)
        return found

    def get(self, artifact_id: str, version: int | None = None) -> Artifact:
        """The latest version, or `version` (`view`)."""
        self.summary(artifact_id)
        found = self.store.get(artifact_id, version)
        if found is None:
            raise NotFound("No such artifact")
        return found

    def history(self, artifact_id: str) -> list[dict]:
        """Its versions, the first first: `[{"version", "author", "created_at"}]` (`view`)."""
        self.summary(artifact_id)
        return self.store.history(artifact_id)

    def save(self, artifact: Artifact, *, expected_version: int | None = None) -> Artifact:
        """Saves a new artifact, theirs (its `id` None), or a new version of one they may `edit`. `expected_version`:
        the version they worked on; `Conflict` when another was saved since."""
        current = self.summary(artifact.id, "edit") if artifact.id is not None else None
        self.policy.validate_save(self.person, current, artifact)
        return self.store.save(replace(artifact, author=self.person.user, owner=self.person.user), expected_version=expected_version)

    def restore(self, artifact_id: str, version: int, *, expected_version: int | None = None) -> Artifact:
        """A new version, theirs, with the content of `version` (`restore`): the history keeps every version."""
        current = self.summary(artifact_id, "restore")
        old = self.get(artifact_id, version)
        draft = replace(old, author=self.person.user)
        self.policy.validate_save(self.person, current, draft)
        return self.store.save(draft, expected_version=expected_version)


class SkillAccess(_Access):
    """The skills of `caller.skills` as that person sees them: `SkillAccess(caller)`, as `ArtifactAccess`.
    Extension points: none (the policy is)."""

    what = "skill"

    def __init__(self, person: Caller):
        super().__init__(person, person.skills)

    def list(self) -> list:
        """The summaries of what they may view, each with its `actions`, by name."""
        return self._seen(self.store.list())

    def get(self, skill_id: str) -> Skill:
        """The skill (`view`)."""
        self.summary(skill_id)
        found = self.store.get(skill_id)
        if found is None:
            raise NotFound("No such skill")
        return found

    def save(self, skill: Skill) -> Skill:
        """Saves a new skill, theirs (its `id` None), or replaces one they may `edit`."""
        current = self.summary(skill.id, "edit") if skill.id is not None else None
        self.policy.validate_save(self.person, current, skill)
        return self.store.save(replace(skill, owner=self.person.user))
