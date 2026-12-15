"""Sign-in, on demand: Firebase Authentication (or Identity Platform), by an email link, Google or GitHub.

The demo stays open: the recorded conversations, the dashboards, their filters and the queries need no account. What
spends or sends needs one: asking the model, Send now, a schedule, a destination. The page signs in with the
Firebase JS SDK, then sends the ID token of the user with each of those requests (`Authorization: Bearer …`); this
file checks it on every request: signed by Google (the keys of securetoken@system.gserviceaccount.com), for this
project (audience and issuer), not expired. The server keeps no session.

Configured by the environment; with none of it, nothing changes and those actions answer « Sign-in is not
configured on this server »:

    FIREBASE_PROJECT_ID=my-project            # the audience of the tokens
    FIREBASE_API_KEY=AIza…                    # the public configuration of the web app, given to the page
    FIREBASE_AUTH_DOMAIN=my-project.firebaseapp.com
    FIREBASE_PROVIDERS=email,google,github    # the ways to sign in the page offers (email and Google by default;
                                              # GitHub once its OAuth app is set in Firebase)
"""

from __future__ import annotations

import hashlib
import os
import time
from dataclasses import dataclass
from typing import Any, Callable

JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
PROVIDERS = ("email", "google", "github")   # those the page knows
DEFAULT_PROVIDERS = ("email", "google")
# The Firebase JS SDK the page imports, and nothing else from that host
FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.5.0"


class AuthError(Exception):
    """A request refused: `status` 401 (sign in), 403 (not allowed) or 503 (sign-in not configured)."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


NOT_CONFIGURED = "Sign-in is not configured on this server"


@dataclass(frozen=True)
class User:
    """A signed-in user: their Firebase uid, and their address when the provider verified it (an email link and
    Google always do; GitHub may not: such a user signs in, but cannot send to an address)."""

    uid: str
    email: str | None
    email_verified: bool
    name: str | None = None
    provider: str | None = None

    @property
    def key(self) -> str:
        """The name of their folder: a hash of the uid, so that no uid is ever a path."""
        return hashlib.sha256(self.uid.encode()).hexdigest()[:32]

    @property
    def verified_email(self) -> str | None:
        return self.email if self.email and self.email_verified else None


def firebase_verifier(project_id: str) -> Callable[[str], dict]:
    """`verify(token) -> claims` for the ID tokens of the project: RS256, the keys of Google (cached), the audience
    and the issuer of the project, exp, iat and auth_time in the past, a subject."""
    import jwt

    keys = jwt.PyJWKClient(JWKS_URL, cache_keys=True, lifespan=3600, timeout=10)
    issuer = f"https://securetoken.google.com/{project_id}"

    def verify(token: str) -> dict:
        key = keys.get_signing_key_from_jwt(token).key
        claims = jwt.decode(token, key, algorithms=["RS256"], audience=project_id, issuer=issuer, leeway=30,
                            options={"require": ["exp", "iat", "sub", "aud", "iss"]})
        if not isinstance(claims.get("sub"), str) or not claims["sub"] or len(claims["sub"]) > 128:
            raise ValueError("no subject")
        if float(claims.get("auth_time", 0)) > time.time() + 30:
            raise ValueError("signed in in the future")
        return claims

    return verify


class Auth:
    """The sign-in of the playground: `config` for the page, `user(authorization)` for each protected request.
    `verify` checks a token (firebase_verifier by default; the tests give a fake)."""

    def __init__(self, project_id: str | None = None, api_key: str | None = None, auth_domain: str | None = None, *,
                 providers: tuple[str, ...] = DEFAULT_PROVIDERS, verify: Callable[[str], dict] | None = None):
        self.project_id = project_id or None
        self.api_key = api_key
        self.auth_domain = auth_domain or (f"{project_id}.firebaseapp.com" if project_id else None)
        self.providers = tuple(provider for provider in providers if provider in PROVIDERS) or DEFAULT_PROVIDERS
        self._verify = verify
        if self.configured and self._verify is None:
            self._verify = firebase_verifier(self.project_id)

    @classmethod
    def from_env(cls, environ: Any = os.environ) -> Auth:
        providers = tuple(item.strip() for item in (environ.get("FIREBASE_PROVIDERS") or "").split(",") if item.strip())
        return cls(environ.get("FIREBASE_PROJECT_ID", "").strip() or None, environ.get("FIREBASE_API_KEY", "").strip() or None,
                   environ.get("FIREBASE_AUTH_DOMAIN", "").strip() or None, providers=providers or DEFAULT_PROVIDERS)

    @property
    def configured(self) -> bool:
        return bool(self.project_id and self.api_key)

    def config(self) -> dict | None:
        """What the page needs to sign in (public: the configuration of a Firebase web app), or None."""
        if not self.configured:
            return None
        return {"apiKey": self.api_key, "authDomain": self.auth_domain, "projectId": self.project_id, "providers": list(self.providers), "sdk": FIREBASE_SDK}

    def user(self, authorization: str | None) -> User:
        """The user of a request, from `Authorization: Bearer <ID token>`. Raises AuthError."""
        if not self.configured:
            raise AuthError(503, NOT_CONFIGURED)
        scheme, _, token = (authorization or "").partition(" ")
        token = token.strip()
        if scheme.lower() != "bearer" or not token or len(token) > 4096:
            raise AuthError(401, "Sign in first")
        try:
            claims = self._verify(token)
        except Exception:  # noqa: BLE001 - any refusal of the token: expired, another project, forged
            raise AuthError(401, "Your sign-in has expired: sign in again") from None
        firebase = claims.get("firebase") if isinstance(claims.get("firebase"), dict) else {}
        email = claims.get("email") if isinstance(claims.get("email"), str) else None
        return User(uid=claims["sub"], email=email.lower() if email else None, email_verified=claims.get("email_verified") is True,
                    name=claims.get("name") if isinstance(claims.get("name"), str) else None, provider=firebase.get("sign_in_provider"))

    def optional_user(self, authorization: str | None) -> User | None:
        """The user when the request carries a valid token, None otherwise (the open demo)."""
        if not self.configured or not authorization:
            return None
        try:
            return self.user(authorization)
        except AuthError:
            return None
