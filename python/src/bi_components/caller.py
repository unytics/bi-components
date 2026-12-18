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
What the person may see and write is in the stores the host gives here: their primitives apply it (`Forbidden`).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from ._rights import Rights

if TYPE_CHECKING:
    from .skills import SkillStore
    from .store import ArtifactStore, ConversationStore

__all__ = ["Caller"]


@dataclass(frozen=True)
class Caller:
    """Who sends a request, as the host knows them:

    - `rights`: what the engine reads with, handed to `engine.query` as it is (required: `None` reads every row with
      the engines of this package);
    - `user`: who they are, a text (an email, an id): the `author` of what they save, and the `owner` of what they
      create. None: nobody signed in;
    - `artifacts`: the `ArtifactStore` of what they see (None: no artifact is kept, save_artifact refuses);
    - `skills`: the `SkillStore` of the skills they read (None: no skill), a `LayeredSkillStore` for several;
    - `conversations`: the `ConversationStore` of their conversations, which the chat app lists, opens, saves after
      each answer, renames and deletes (None: the page keeps them in the browser). Whose conversations it holds is
      the store's: give each person theirs;
    - `context`: anything else of the host (a dict, an object), for its own tools: the library never reads it.
    Extension points: none (a value); the stores are yours."""

    rights: Rights
    user: str | None = None
    artifacts: ArtifactStore | None = None
    skills: SkillStore | None = None
    conversations: ConversationStore | None = None
    context: Any = None

    def __post_init__(self) -> None:
        from .skills import SkillStore
        from .store import ArtifactStore, ConversationStore

        if self.user is not None and not isinstance(self.user, str):
            raise TypeError("user is a text (an email, an id), or None")
        if self.artifacts is not None and not isinstance(self.artifacts, ArtifactStore):
            raise TypeError("artifacts is an ArtifactStore (FileSystemArtifactStore, MemoryArtifactStore, yours), or None")
        if self.skills is not None and not isinstance(self.skills, SkillStore):
            raise TypeError("skills is a SkillStore (FileSystemSkillStore, LayeredSkillStore, yours), or None")
        if self.conversations is not None and not isinstance(self.conversations, ConversationStore):
            raise TypeError("conversations is a ConversationStore (FileSystemConversationStore, MemoryConversationStore, yours), or None")
