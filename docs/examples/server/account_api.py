"""The API of a signed-in user (server.py mounts it under the page): who they are, their destinations, and the Admin
view. Every route reads the user from the ID token of the request (auth.py): 503 when sign-in is not configured, 401
without a valid token.

    GET    api/me       their address, whether they are an admin, their quotas left
    GET    api/admin    the sends and the questions to the model (the admins of settings.yaml)

Their conversations, their dashboards, their skills and their destinations are the routes of the chat kit
(api/conversations, api/artifacts, api/skills, api/destinations: server.py), on the stores of their space (`Playground.caller`): the engine and the example
a conversation went on from are in its `metadata`, the outline and the outputs of a dashboard in the list of the kit.
"""

from __future__ import annotations

from typing import Annotated, Any, Callable

from fastapi import APIRouter, Depends, Header, HTTPException

from accounts import Space, Spaces
from auth import Auth, AuthError, User
from usage import QuotaError, Usage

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


def account_router(*, auth: Auth, spaces: Spaces, usage: Usage, identity: Any) -> APIRouter:
    """The routes of a signed-in user."""
    router = APIRouter()
    signed_in = user_dependency(auth, spaces)

    @router.get("/api/me")
    def me(account: tuple = Depends(signed_in)) -> dict:
        user, _ = account
        return {"email": user.email, "email_verified": user.email_verified, "name": user.name, "admin": identity.is_admin(user),
                "quotas": usage.remaining(user.uid)}

    # --- the Admin view ---

    @router.get("/api/admin")
    def admin(account: tuple = Depends(signed_in)) -> dict:
        user, _ = account
        if not identity.is_admin(user):
            raise HTTPException(status_code=403, detail="The Admin view is for the admins of settings.yaml")
        return usage.report()

    return router
