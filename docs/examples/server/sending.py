"""What a user of the playground may send, and where: the library renders, the host sends.

**Send** and **Schedules**, in the frame of a dashboard, are the chat kit's, with what `Playground.caller` gives it. A
user sends only to themselves: to « My email », their verified address (`personal_destinations`, SendGridEmail), and to
the webhooks of their own Slack, Teams and Google Chat (« Destinations » in the account menu, accounts.py, kept
encrypted). The schedules that are due run when a scheduler (Cloud Scheduler, cron) calls POST api/run-schedules.

Every send is logged for the Admin view (usage.py): who, what, when, to which destination (its name), ok or not.
Never an address.

The email goes through SendGrid when the environment has SENDGRID_API_KEY and SENDGRID_FROM (a verified sender of
the account); without them, « My email » says that email is off.
"""

from __future__ import annotations

import os
import threading
import time
from collections import deque
from typing import Any, Callable

from bi_components import PersonalDestination
from bi_components.channels import SendGridEmail

from usage import QuotaError

MY_EMAIL = "email"   # the id of the user's own address among their destinations


def email_sender(environ: Any = os.environ) -> Callable[[str], Any] | None:
    """`make(to)`: the SendGrid channel of this server to one address, or None when email is off."""
    key, sender = (environ.get("SENDGRID_API_KEY") or "").strip(), (environ.get("SENDGRID_FROM") or "").strip()
    if not key or not sender:
        return None
    name = (environ.get("SENDGRID_FROM_NAME") or "BI Components playground").strip()
    return lambda to: SendGridEmail(key, sender, [to], sender_name=name, name="My email")


EMAIL_OFF = "Email is off on this server: SENDGRID_API_KEY and SENDGRID_FROM are not set"
UNVERIFIED = "Your sign-in address is not verified: sign in with an email link to receive emails"


def personal_destinations(user: Any, make_email: Callable[[str], Any] | None) -> list[PersonalDestination]:
    """« My email », for the routes of the kit: off when the server sends no email, or when their address is not
    verified (some GitHub accounts)."""
    if not user.email:
        return []
    off = EMAIL_OFF if make_email is None else UNVERIFIED if not user.verified_email else None
    return [PersonalDestination(MY_EMAIL, "My email", None if off else (lambda: make_email(user.verified_email)), kind="email", address=user.email, off=off)]


class RateLimit:
    """At most `count` sends a minute from this process, whoever asks."""

    def __init__(self, count: int = 10, seconds: float = 60):
        self.count, self.seconds = count, seconds
        self.times: deque[float] = deque()
        self.lock = threading.Lock()

    def take(self) -> None:
        now = time.monotonic()
        with self.lock:
            while self.times and now - self.times[0] > self.seconds:
                self.times.popleft()
            if len(self.times) >= self.count:
                raise QuotaError("Too many sends: try again in a minute")
            self.times.append(now)
