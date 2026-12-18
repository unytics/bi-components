"""The API of a signed-in user (server.py mounts it under the page): who they are, their destinations, their
conversations, and the Admin view. Every route reads the user from the ID token of the request (auth.py): 503 when
sign-in is not configured, 401 without a valid token.

    GET    api/me                           their address, whether they are an admin, their quotas left, their destinations
    POST   api/me/destinations              {name, kind, url}: a webhook of theirs, encrypted (accounts.py)
    DELETE api/me/destinations/{id}
    POST   api/me/destinations/{id}/test    a sample card, sent to it
    GET    api/me/conversations             their conversations (summaries)
    GET    api/me/conversations/{id}
    PUT    api/me/conversations/{id}        {title, messages, history, engine, source}: kept after each answer, under
                                            the id the page chose (the same id again replaces it: never a copy)
    PATCH  api/me/conversations/{id}        {title}: renamed
    DELETE api/me/conversations/{id}
    GET    api/me/artifacts                 their dashboards (summaries, no HTML), each with the conversation it comes
                                            from, its outline and its outputs: the Artifacts view
    GET    api/me/skills                    their personal skills (summaries: id, name, description, updated_at,
                                            actions), those save_skill keeps
    GET    api/me/skills/{id}               one of them: its markdown and its body
    DELETE api/me/skills/{id}
    GET    api/admin                        the sends and the questions to the model (the admins of settings.yaml)
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Callable

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

from bi_components import Conversation
from bi_components.errors import Invalid, SkillError
from bi_components.store import _check_id as check_id
from bi_components.skills import SkillSummary
from bi_components.channels import CardOutput

from accounts import DestinationError, Space, Spaces
from auth import Auth, AuthError, User
from stores import artifact_cards, artifact_links, skill_card, skill_json
from usage import QuotaError, Usage

MAX_CONVERSATION = 2 * 1024 * 1024   # bytes of a conversation kept for a user
MY_EMAIL = "email"                   # the id of their own address among their destinations


# The sample card « Test » sends: the shape of each channel, what the renderer of the package writes
def sample_card(kind: str) -> CardOutput:
    text = "A test from the BI Components playground: this destination works."
    payloads = {
        "slack": {"text": text, "blocks": [{"type": "section", "text": {"type": "mrkdwn", "text": f"*BI Components playground*\n{text}"}}]},
        "teams": {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "content": {
            "$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard", "version": "1.4",
            "body": [{"type": "TextBlock", "text": "BI Components playground", "weight": "Bolder", "size": "Medium"},
                     {"type": "TextBlock", "text": text, "wrap": True}]}}]},
        "google_chat": {"text": text, "cardsV2": [{"cardId": "test", "card": {"header": {"title": "BI Components playground"},
                                                                         "sections": [{"widgets": [{"textParagraph": {"text": text}}]}]}}]},
    }
    return CardOutput(name=kind, kind=kind, card={}, payload=payloads[kind], size=0)


class NewDestination(BaseModel):
    name: str
    kind: str
    url: str


class SavedConversation(BaseModel):
    title: str = ""
    messages: list[Any] = []
    history: list[Any] = []
    engine: str | None = None
    source: str | None = None    # the title of the recorded example it went on from, if any


class NewTitle(BaseModel):
    title: str


def http_error(error: Exception) -> HTTPException:
    if isinstance(error, AuthError):
        return HTTPException(status_code=error.status, detail=str(error))
    if isinstance(error, QuotaError):
        return HTTPException(status_code=429, detail=str(error))
    return HTTPException(status_code=422, detail=str(error))


def user_dependency(auth: Auth, spaces: Spaces) -> Callable[..., tuple[User, Space]]:
    """The dependency of a protected route: (the user, their space), or 503 / 401."""

    def signed_in(authorization: Annotated[str | None, Header()] = None) -> tuple[User, Space]:
        try:
            user = auth.user(authorization)
        except AuthError as error:
            raise http_error(error) from None
        return user, spaces.of(user)

    return signed_in


def stored_conversation(space: Space, conversation: str) -> Conversation | None:
    """A conversation of the user: None when there is none, or when `conversation` is not an id. One saved by another
    version of BI Components (another contract) is refused with what the store says: 409, never read as missing."""
    try:
        check_id(conversation)
    except ValueError:
        return None
    try:
        return space.conversations.get(conversation)
    except Invalid as error:
        raise HTTPException(status_code=409, detail=str(error)) from None


EMAIL_OFF = "Email is off on this server: SENDGRID_API_KEY and SENDGRID_FROM are not set"
UNVERIFIED = "Your sign-in address is not verified: sign in with an email link to receive emails"


def my_destinations(user: User, space: Space, email: bool = False) -> list[dict]:
    """Where they may send: their address, then their webhooks. « My email » is off when the server sends no email,
    or when their address is not verified (some GitHub accounts)."""
    off = EMAIL_OFF if not email else UNVERIFIED if not user.verified_email else None
    mail = [{"id": MY_EMAIL, "name": "My email", "kind": "email", "channel": "Email", "address": user.email or "", **({"off": off} if off else {})}] if user.email else []
    return [*mail, *space.destinations()]


def account_router(*, auth: Auth, spaces: Spaces, usage: Usage, identity: Any, email: bool = False,
                   send_test: Callable[[Any, Any], Any] | None = None) -> APIRouter:
    """The routes of a signed-in user."""
    router = APIRouter()
    signed_in = user_dependency(auth, spaces)

    @router.get("/api/me")
    def me(account: tuple = Depends(signed_in)) -> dict:
        user, space = account
        return {"email": user.email, "email_verified": user.email_verified, "name": user.name, "admin": identity.is_admin(user),
                "quotas": usage.remaining(user.uid), "destinations": my_destinations(user, space, email)}

    @router.post("/api/me/destinations")
    def add_destination(body: NewDestination, account: tuple = Depends(signed_in)) -> dict:
        user, space = account
        try:
            added = space.add_destination(body.name, body.kind, body.url)
        except DestinationError as error:
            raise http_error(error) from None
        return {"destination": added, "destinations": my_destinations(user, space, email)}

    @router.delete("/api/me/destinations/{destination}")
    def delete_destination(destination: str, account: tuple = Depends(signed_in)) -> dict:
        user, space = account
        if not space.delete_destination(destination):
            raise HTTPException(status_code=404, detail="No such destination")
        return {"destinations": my_destinations(user, space, email)}

    @router.post("/api/me/destinations/{destination}/test")
    def test_destination(destination: str, account: tuple = Depends(signed_in)) -> dict:
        """A sample card to one of their webhooks: counted as a send, logged."""
        user, space = account
        try:
            usage.check_send(user.uid)
            channel = space.channel(destination)
        except (DestinationError, QuotaError) as error:
            raise http_error(error) from None
        result = (send_test or (lambda channel, card: channel.send(card)))(channel, sample_card(channel.kind))
        usage.log_send(uid=user.uid, user=user.email or user.uid, artifact=None, title="Test", output=channel.kind, destination=channel.name,
                       kind=channel.kind, ok=result.ok, message=result.message)
        return result.to_dict()

    # --- their conversations ---

    @router.get("/api/me/conversations")
    def conversations(account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        sources = space.sources()
        return {"conversations": [{**summary.to_dict(), "source": sources.get(summary.id)} for summary in space.conversations.list(limit=100)]}

    @router.get("/api/me/conversations/{conversation}")
    def conversation(conversation: str, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        found = stored_conversation(space, conversation)
        if found is None:
            raise HTTPException(status_code=404, detail="No such conversation")
        return {"id": found.id, "title": found.title, "messages": found.messages, "history": found.metadata.get("history", []),
                "engine": found.metadata.get("engine"), "source": space.sources().get(found.id), "mine": True}

    @router.put("/api/me/conversations/{conversation}")
    def save_conversation(conversation: str, body: SavedConversation, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        if len(json.dumps(body.model_dump()).encode()) > MAX_CONVERSATION:
            raise HTTPException(status_code=413, detail="This conversation is too long to be kept: start a new one")
        try:
            previous = space.conversations.get(conversation)
            messages = [message for message in body.messages if isinstance(message, dict)]
            # Its dashboards, linked to it (their outline and outputs too): the Artifacts view lists them without reading it
            kept = Conversation(id=conversation, title=body.title.strip()[:200], messages=messages, artifacts=artifact_links(messages),
                                metadata={"history": body.history, "engine": body.engine},
                                **({"created_at": previous.created_at} if previous else {}))
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        space.conversations.save(kept)
        if previous is None and body.source:
            space.set_source(kept.id, body.source.strip()[:200])
        return {"id": kept.id, "updated_at": kept.updated_at}

    @router.patch("/api/me/conversations/{conversation}")
    def rename_conversation(conversation: str, body: NewTitle, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        title = " ".join(body.title.split())[:200]
        if not title:
            raise HTTPException(status_code=422, detail="A title cannot be empty")
        found = stored_conversation(space, conversation)
        if found is None:
            raise HTTPException(status_code=404, detail="No such conversation")
        found.title = title
        space.conversations.save(found)
        return {"id": found.id, "title": title}

    @router.delete("/api/me/conversations/{conversation}")
    def delete_conversation(conversation: str, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        try:
            deleted = space.conversations.delete(conversation)
        except ValueError:
            deleted = False
        if not deleted:
            raise HTTPException(status_code=404, detail="No such conversation")
        space.set_source(conversation, None)
        return {"deleted": True}

    # --- their dashboards: the Artifacts view ---

    @router.get("/api/me/artifacts")
    def artifacts(account: tuple = Depends(signed_in)) -> dict:
        """The dashboards of the user, the most recent first, each with the conversation of theirs it comes from (or
        None: a schedule set on a recorded one, a conversation deleted), its outline and its outputs. The lists of their two stores
        only: no HTML, nothing of anyone else."""
        _, space = account
        return {"artifacts": artifact_cards(space.artifacts, space.conversations, limit=100)}

    # --- their personal skills: the Skills view (save_skill writes them, from any of their conversations) ---

    @router.get("/api/me/skills")
    def skills(account: tuple = Depends(signed_in)) -> dict:
        """Their own skills, by id: never anyone else's, never the certified or demo ones (api/config lists those)."""
        _, space = account
        return {"skills": [skill_card(summary, "mine", summary.actions) for summary in space.skills.list()]}

    @router.get("/api/me/skills/{skill_id}")
    def skill(skill_id: str, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        try:
            found = space.skills.get(skill_id)
        except SkillError:
            found = None
        if found is None:
            raise HTTPException(status_code=404, detail="No such skill of yours")
        return skill_json(found, "mine", space.skills.actions(SkillSummary.of(found)))

    @router.delete("/api/me/skills/{skill_id}")
    def delete_skill(skill_id: str, account: tuple = Depends(signed_in)) -> dict:
        _, space = account
        try:
            deleted = space.skills.delete(skill_id)
        except SkillError:
            deleted = False
        if not deleted:
            raise HTTPException(status_code=404, detail="No such skill of yours")
        return {"deleted": True}

    # --- the Admin view ---

    @router.get("/api/admin")
    def admin(account: tuple = Depends(signed_in)) -> dict:
        user, _ = account
        if not identity.is_admin(user):
            raise HTTPException(status_code=403, detail="The Admin view is for the admins of settings.yaml")
        return usage.report()

    return router
