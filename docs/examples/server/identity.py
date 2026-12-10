"""Who is looking, and what they may see: the rights of the viewer, applied by the engines to every query
(row-level security, `{dimension: [allowed values]}`; None: every row).

THE DEMO HAS NO SIGN-IN. The playground page names a viewer profile in each request (its account menu): an unknown or
missing profile sees nothing. The MCP endpoint and the page of a saved artifact have no authentication: everyone
sees every row of the sample orders.

In production, write a class with the same three methods that reads the signed-in user: from the session cookie
or a header of the request (the playground, the page of an artifact), from the OAuth token of the MCP session
(FastMCP checks it: `get_access_token()`), and map them to their rights. Then instantiate it in server.py.
"""

from __future__ import annotations

from typing import Any

from fastmcp.server.dependencies import get_access_token

NO_ACCESS = {"country": []}  # an empty list of allowed values means "access denied", never "no restriction"

# The viewers of the playground. With Cube, the rules are Cube's: each profile has a token carrying its countries,
# which Cube adds to every query (queryRewrite in docs/examples/cube/cube.js). These tokens are public, signed with
# the public secret of the example (dev-secret-for-the-example), and only because the data is the public sample
# orders: the first two are the tokens of docs/examples/cube.md. With your data, your backend signs a short token
# for the signed-in viewer.
PROFILES = {
    "global_hq": {
        "name": "Global HQ", "initials": "HQ", "description": "Sees every country", "row_level_filters": {},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoiZ2xvYmFsX2hxIiwiaWF0IjoxNzk2NzYyODk4LCJleHAiOjE5NTQ0NDI4OTh9.R5bpsUpUD2J-3ScFBEAy5g9XXKtUn-r2Yt-ZzrT6PAM",
    },
    "western_europe": {
        "name": "Western Europe", "initials": "WE", "description": "France, Germany and Spain only", "row_level_filters": {"country": ["France", "Germany", "Spain"]},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoid2VzdGVybl9ldXJvcGUiLCJjb3VudHJpZXMiOlsiRnJhbmNlIiwiR2VybWFueSIsIlNwYWluIl0sImlhdCI6MTc5Njc2Mjg5OCwiZXhwIjoxOTU0NDQyODk4fQ.hG05DRURgXk3mk2o1-a8ktymbHtibmpALehZ8NhXDTQ",
    },
    "unprovisioned": {
        "name": "Unprovisioned", "initials": "?", "description": "No country granted: refused everywhere", "row_level_filters": {"country": []},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoidW5wcm92aXNpb25lZCIsImNvdW50cmllcyI6W10sImlhdCI6MTc5Njc2Mjg5OCwiZXhwIjoxOTU0NDQyODk4fQ.fLlEODFMkuaN1c6M1AmDCof_sWerJ6IGp4yfwTUXDMI",
    },
}


class DemoIdentity:
    """The viewers of the demo: profiles chosen by the page, and no authentication on the MCP side."""

    def __init__(self, profiles: dict[str, dict] = PROFILES, session_rights: dict | None = None):
        self.profiles = profiles
        self._session_rights = session_rights   # the rights of an MCP session and of the page of an artifact

    def rights(self, profile: Any) -> dict:
        """The rights of the viewer of the playground page, named by the request. Unknown or missing: nothing."""
        return self.profiles[profile]["row_level_filters"] if isinstance(profile, str) and profile in self.profiles else NO_ACCESS

    def session_rights(self) -> dict | None:
        """The rights of whoever calls an MCP tool or opens the page of a saved artifact. A real server reads them
        from the token of the session (get_access_token()) or the cookie of the request."""
        return self._session_rights

    def author(self) -> str | None:
        """Who calls the tool, from the token of the session when the server checks one (OAuth); none here."""
        try:
            token = get_access_token()
        except Exception:  # noqa: BLE001 - no request, no authentication
            return None
        if token is None:
            return None
        claims = getattr(token, "claims", None) or {}
        return claims.get("email") or claims.get("sub") or getattr(token, "client_id", None)

    def public_profiles(self) -> list[dict]:
        """What the page shows of each viewer: never their rules (they stay on the server). The Cube token of each is
        public (see PROFILES)."""
        return [{"id": profile_id, **{key: profile[key] for key in ("name", "initials", "description", "cube_token")}} for profile_id, profile in self.profiles.items()]
