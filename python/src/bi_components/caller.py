"""Who sends a request, in one object: `Caller`, which the host makes once per request and the library hands to
every tool, every query and every store.

    from bi_components import Caller

    def caller(request) -> Caller:              # request: the Starlette request (None outside HTTP: an MCP server in stdio)
        user = request.user                     # as your sign-in, or the OAuth token of the MCP session, sets it
        return Caller(user=user.email, rights=rights_of(user), artifacts=artifact_store_for(user),
                      skills=skill_store_for(user), conversations=conversation_store_for(user))

    create_chat_app(engine, ask, caller=caller)      # bi_components.chat
    create_mcp_server(engine, caller=caller)         # bi_components.mcp

The library reads the request once, through this function, and nothing of it afterwards: the engine gets
`caller.rights` (opaque: whatever your engine reads, a dict of allowed values, a user object, a token), `save_artifact`,
`get_skill` and `save_skill` go to `caller.artifacts` and `caller.skills`, the conversations of the chat app to
`caller.conversations`, the tools of the host get the whole caller.
What the person may do with what the stores keep is decided by `policy` (bi_components.policy).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Callable

from ._rights import Rights
from .policy import Policy

if TYPE_CHECKING:
    from .destinations import DestinationStore, PersonalDestination, SendLog
    from .channels import Channel
    from .schedules import ScheduleStore
    from .skills import SkillStore
    from .store import ArtifactStore, ConversationStore
    from .usage import UsageLog

__all__ = ["Caller"]


@dataclass(frozen=True)
class Caller:
    """Who sends a request, as the host knows them:

    - `rights`: what the engine reads with, handed to `engine.query` as it is (required: `None` reads every row with
      the engines of this package);
    - `user`: who they are, a text (an email, an id): the `author` of what they save, and the `owner` of what they
      create. None: nobody signed in;
    - `rights_of`: whose `rights` these are, when they are not those of `user` (someone who borrows them to check what
      another receives): written in what they send, and in the `SendLog`. None: their own;
    - `artifacts`: the `ArtifactStore` of what they see (None: no artifact is kept, save_artifact refuses);
    - `skills`: the `SkillStore` of the skills they read (None: no skill), a `LayeredSkillStore` for several;
    - `conversations`: the `ConversationStore` of their conversations, which the chat app lists, opens, saves after
      each answer, renames and deletes (None: the page keeps them in the browser). Whose conversations it holds is
      the store's: give each person theirs;
    - `groups`: the groups they are in (texts), which an artifact or a skill can be shared with;
    - `policy`: the `Policy` that decides what they may do with each object: by default its owner everything, whoever it
      is shared with the actions of their level, the others nothing;
    - `destinations`: the `DestinationStore` where people add and share the webhooks they send to (None: none is added);
    - `personal_destinations`: the `PersonalDestination`s the host gives them (« My email », « Me on Teams »);
    - `sends`: the `SendLog` where each send is kept (None: not kept);
    - `usage`: the `UsageLog` where each call of the model for them is kept (None: not kept);
    - `schedules`: the `ScheduleStore` of the sends that go by themselves (None: none is made; they still send by hand);
    - `email_list(emails)`: the channel that sends to a list of addresses, `lambda emails: SmtpEmail(..., to=emails)`
      (None: nobody sends to a list);
    - `context`: anything else of the host (a dict, an object), for its own tools: the library never reads it.
    Extension points: none (a value); the stores are yours."""

    rights: Rights
    user: str | None = None
    artifacts: ArtifactStore | None = None
    skills: SkillStore | None = None
    conversations: ConversationStore | None = None
    context: Any = None
    groups: tuple[str, ...] = ()
    policy: Policy = field(default_factory=Policy)
    destinations: DestinationStore | None = None
    personal_destinations: tuple[PersonalDestination, ...] = ()
    sends: SendLog | None = None
    schedules: ScheduleStore | None = None
    email_list: Callable[[list[str]], Channel] | None = None
    usage: UsageLog | None = None
    rights_of: str | None = None

    def __post_init__(self) -> None:
        from .destinations import DestinationStore, PersonalDestination, SendLog
        from .schedules import ScheduleStore
        from .skills import SkillStore
        from .store import ArtifactStore, ConversationStore
        from .usage import UsageLog

        if self.user is not None and not isinstance(self.user, str):
            raise TypeError("user is a text (an email, an id), or None")
        if self.rights_of is not None and not isinstance(self.rights_of, str):
            raise TypeError("rights_of is a text (an email, an id): whose rights these are; or None")
        if isinstance(self.groups, str) or not all(isinstance(group, str) for group in self.groups):
            raise TypeError("groups is a list of texts: the groups of the person")
        object.__setattr__(self, "groups", tuple(self.groups))
        if not isinstance(self.policy, Policy):
            raise TypeError("policy is a Policy (bi_components.Policy, or a subclass of yours), an instance")
        if self.artifacts is not None and not isinstance(self.artifacts, ArtifactStore):
            raise TypeError("artifacts is an ArtifactStore (FileSystemArtifactStore, MemoryArtifactStore, yours), or None")
        if self.skills is not None and not isinstance(self.skills, SkillStore):
            raise TypeError("skills is a SkillStore (FileSystemSkillStore, LayeredSkillStore, yours), or None")
        if self.conversations is not None and not isinstance(self.conversations, ConversationStore):
            raise TypeError("conversations is a ConversationStore (FileSystemConversationStore, MemoryConversationStore, yours), or None")

        if self.destinations is not None and not isinstance(self.destinations, DestinationStore):
            raise TypeError("destinations is a DestinationStore (FileSystemDestinationStore, MemoryDestinationStore, yours), or None")
        object.__setattr__(self, "personal_destinations", tuple(self.personal_destinations))
        if not all(isinstance(one, PersonalDestination) for one in self.personal_destinations):
            raise TypeError("personal_destinations is a list of PersonalDestination")
        if self.sends is not None and not isinstance(self.sends, SendLog):
            raise TypeError("sends is a SendLog (FileSystemSendLog, MemorySendLog, yours), or None")
        if self.schedules is not None and not isinstance(self.schedules, ScheduleStore):
            raise TypeError("schedules is a ScheduleStore (FileSystemScheduleStore, MemoryScheduleStore, yours), or None")
        if self.usage is not None and not isinstance(self.usage, UsageLog):
            raise TypeError("usage is a UsageLog (FileSystemUsageLog, MemoryUsageLog, yours), or None")
        if self.email_list is not None and not callable(self.email_list):
            raise TypeError("email_list is a function email_list(emails) that returns a channel, or None")

    @property
    def principals(self) -> frozenset[str]:
        """Who they are, for a share: their `user` and their `groups`."""
        return frozenset((*self.groups, *((self.user,) if self.user is not None else ())))
