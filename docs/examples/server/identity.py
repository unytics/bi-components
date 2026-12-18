"""Who is looking, and what they may see: the rights of the viewer, applied by the engines to every query
(row-level security, `{dimension: [allowed values]}`; None: every row).

The rights of the demo do not depend on the sign-in: the playground page names a viewer profile in each request (its
account menu), signed in or not, and an unknown or missing profile sees nothing. Signing in (auth.py) unlocks the
model and the sends; the addresses of settings.yaml (`admins`) also see the Admin view. The MCP endpoint and the page
of a saved artifact have no authentication: everyone sees every row of the sample orders.

In production, write a class with the same three methods that reads the signed-in user: from the session cookie
or a header of the request (the playground, the page of an artifact), from the OAuth token of the MCP session
(FastMCP checks it: `get_access_token()`), and map them to their rights. Then instantiate it in server.py.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml
from bi_components import Caller

NO_ACCESS = {"country": []}  # an empty list of allowed values means "access denied", never "no restriction"

SETTINGS_FILE = Path(__file__).with_name("settings.yaml")


def load_settings(path: Path = SETTINGS_FILE, environ: Any = os.environ) -> dict:
    """settings.yaml: the configuration as code (admins, quotas, prices, profiles), the limits of the
    environment over those of the file, and so are the admins (BIC_ADMINS)."""
    settings = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    quotas = dict(settings.get("quotas") or {})
    for name, variable, kind in (("questions_per_day", "BIC_QUESTIONS_PER_DAY", int), ("sends_per_day", "BIC_SENDS_PER_DAY", int),
                                 ("daily_spend_usd", "BIC_DAILY_SPEND_USD", float)):
        if (environ.get(variable) or "").strip():
            quotas[name] = kind(environ[variable])
    settings["quotas"] = quotas
    admins = settings.get("admins") or []
    if (environ.get("BIC_ADMINS") or "").strip():   # the addresses of the deployment, comma-separated: they win
        admins = environ["BIC_ADMINS"].split(",")
    settings["admins"] = [str(address).strip().lower() for address in admins if str(address).strip()]
    return settings


SETTINGS = load_settings()
# The viewers of the playground (settings.yaml, `profiles`)
PROFILES = SETTINGS["profiles"]


class DemoIdentity:
    """The viewers of the demo: profiles chosen by the page, and no authentication on the MCP side."""

    def __init__(self, profiles: dict[str, dict] = PROFILES, session_rights: dict | None = None, admins: list[str] | None = None):
        self.profiles = profiles
        self._session_rights = session_rights   # the rights of an MCP session and of the page of an artifact
        self.admins = set(SETTINGS["admins"] if admins is None else admins)

    def is_admin(self, user: Any) -> bool:
        """A signed-in user whose verified address is in `admins` of settings.yaml: they see the Admin view."""
        email = getattr(user, "verified_email", None)
        return bool(email) and email.lower() in self.admins

    def rights(self, profile: Any) -> dict:
        """The rights of the viewer of the playground page, named by the request. Unknown or missing: nothing."""
        return self.profiles[profile]["rights"] if isinstance(profile, str) and profile in self.profiles else NO_ACCESS

    def session_rights(self) -> dict | None:
        """The rights of whoever calls an MCP tool or opens the page of a saved artifact. A real server reads them
        from the token of the session (get_access_token()) or the cookie of the request."""
        return self._session_rights

    def caller(self, request: Any, *, artifacts: Any = None) -> Caller:
        """Who calls a tool of the MCP endpoint (`request`: the HTTP request of the call), as the package reads it once
        per call (bi_components.Caller): the rights of the session, who they are, and where save_artifact keeps their
        dashboards. A real server reads them from the request: `request.user`, its token or its cookie."""
        return Caller(rights=self.session_rights(), user=self.user(), artifacts=artifacts)

    def user(self) -> str | None:
        """Who calls the tool, from the token of the session when the server checks one (OAuth): its email, its
        subject or its client; none here."""
        from fastmcp.server.dependencies import get_access_token

        try:
            token = get_access_token()
        except Exception:  # noqa: BLE001 - no request, no authentication
            return None
        claims = (getattr(token, "claims", None) or {}) if token is not None else {}
        return claims.get("email") or claims.get("sub") or getattr(token, "client_id", None)

    def public_profiles(self) -> list[dict]:
        """What the page shows of each viewer: never their rules (they stay on the server). The Cube token of each is
        public (see PROFILES)."""
        return [{"id": profile_id, **{key: profile[key] for key in ("name", "initials", "description", "cube_token")}} for profile_id, profile in self.profiles.items()]
