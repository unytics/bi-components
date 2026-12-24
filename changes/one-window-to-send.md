### Added

- **One window to send and to schedule**: **Schedule**, in the frame of a dashboard, lists its schedules and adds one, and **Send now**, in the same form, sends at once what is typed, to whichever recipients are chosen, without saving it. Without `Caller.schedules`, the button is **Send** and the form has no recurrence.
- **A reader may schedule**: with the action `send`, a person makes schedules of an artifact they only read, sent with their rights, and sees, changes, suspends and deletes theirs only.
- The action `manage_schedules` (the owner, by default) sees every schedule of an artifact, suspends or deletes one, and never changes it. Its author reads who suspended it (`Schedule.suspended_by`).
- A schedule sends the latest version at each run (`version=None`), or one version. The page proposes the latest for oneself, the version shown for others, and says what each means for the recipients.
- **A message says who sent it**, first, in the email and the Teams, Slack and Google Chat messages: "Sent by ...", "Scheduled by ...", and whose rights read the figures when `Caller.rights_of` (new) names someone else than `user`. `note` in `render_options`, and in `Artifact.render` and `Plan.render`, gives a text of yours, or none (`note=""`).
- The button clicked in the windows of a send, a schedule and a destination turns until the server answers.

### Fixed

- The icon of **Versions** was a clock, read as a schedule: it is now that of a history.

### Changed: the action `schedule` is gone, `send` sends now or by a schedule

| Before | After |
|---|---|
| A level or `Policy.actions` with `"schedule"` | Refused with a message. `"send"`: send now, and make schedules of one's own; `"manage_schedules"`: see, suspend and delete those of everyone |
| `"send"` without `"schedule"`: sends, does not schedule | `Caller(schedules=None)` for whoever may not schedule: **a policy that gave `send` alone now gives the schedules too** |
| Whoever may `schedule` sees and changes every schedule of the artifact | One's own only; the others with `manage_schedules`, to suspend or delete |

### Changed: a schedule sends the version chosen, with nothing to confirm

- `ScheduleAccess.confirm` and `may_confirm`, `PATCH api/schedules/{id}` with `{version}`, `waiting` in the answers of the artifacts and the schedules, and the banner "New version by ..., not sent yet" are gone.
- `ScheduleAccess.save(id, version=...)` requires `version`: a number, or `None` for the latest at each run. The route takes a number or `null`.
- **A schedule already saved keeps its version**, and does not follow the later ones of its author any more: open it and choose "Always the latest version" for that.
- A schedule keeps its author: only they change it.

### Changed: there is no test of a send

- `send_artifact(..., test=True)`, `test` in `POST api/artifacts/{id}/send` and in `client.artifacts.send` are refused: a send goes to whoever is chosen, now or later. `check_quota` is asked for `"test"` for the test of a destination only.
- The texts `sendOutput`, `sendTo`, `sendTest`, `sendTested`, `scheduleWaiting`, `scheduleWaitingTo`, `scheduleConfirm` and `scheduleConfirmed` of `createChat` are gone; `schedule`, `scheduleTitle`, `scheduleVersion`, `alwaysLatest`, `thisVersion`, `latestVersion`, `scheduleOthers`, `scheduleLatest`, `scheduleLatestOf` and `suspendedBy` are new.
