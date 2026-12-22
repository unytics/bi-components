### Added

- Schedules: `Caller(schedules=FileSystemScheduleStore(folder))` puts a **Schedules** tab in the window of a send: every
  day, some days of the week or a day of the month, at a time in a time zone, to several destinations. A schedule sends
  the version its author confirmed, with their rights of the moment. A later version of theirs is followed; one of
  someone else waits: the frame says so, and whoever may use every destination confirms it and becomes the author.
- `run_due_schedules(engine, schedules, caller_of)`, to call every few minutes, or `run_schedule(schedule_id, ...)` and
  `Schedule.cron()` for a scheduler of yours. Each occurrence is claimed before it is sent (`ScheduleStore.claim`). What
  fails is a `ScheduleError`, whose `code` says what (author, artifact, output, destination, quota, send).
- An email to a list of addresses, now or scheduled: `Caller(email_list=lambda emails: SmtpEmail(..., to=emails))`, for
  whoever has the action `email_list`; `Policy.validate_recipients(person, emails)` refuses some.
- `GET api/artifacts?output=teams&destination=<id>`, `client.artifacts.list({ output, destination })` and
  `ArtifactAccess.list(output=, destination=)`: the artifacts with an output, those scheduled to a destination.
- The playground schedules with it: several schedules per dashboard, at a time and on days you choose. The schedules made
  there before are to be made again.

### Changed: the level `edit` may schedule

The default level `edit` of an artifact gives `schedule` too, and `Policy.check_quota` is asked for `"schedule"` (a new
one) and `"scheduled_send"`. Levels of your own do not have it:

```python
Level("edit", "Editor", ("view", "edit", "restore", "send"))              # before
Level("edit", "Editor", ("view", "edit", "restore", "send", "schedule"))  # after
```
