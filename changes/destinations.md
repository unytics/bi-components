### Added

- Destinations: the webhooks people add and share (`Caller.destinations`, a `DestinationStore`: `FileSystemDestinationStore(root, vault=FernetVault(key))`, `MemoryDestinationStore`, yours), and those the host gives each person (`Caller.personal_destinations`, `PersonalDestination`: « My email »). The address of a webhook is sealed, and never goes back to a page. In the kit: Destinations, at the foot of the sidebar or by `chat.openDestinations()`.
- Send, in the frame of a dashboard: an output to a destination now, or a test to oneself, and the sends of the dashboard. In Python: `send_artifact(person, engine, artifact_id, deliveries)`.
- The policy decides of them: `destination_levels`, `may_add_destination`, `validate_destination`, and `check_quota`, which raises `QuotaExceeded` (429).
- The log of the sends: `Caller.sends`, a `SendLog` (`FileSystemSendLog`, `MemorySendLog`, yours).
- `create_chat_app(render_options=...)`: how what is sent is rendered (the link to the dashboard, the time zone).
- The routes `api/destinations`, `api/destinations/{id}`, `.../test`, `.../sharing` and `api/artifacts/{id}/send`, and their methods in `createClient`.

### Changed: the level `edit` of an artifact lets send it

`Policy.artifact_levels` gives `send` to editors, and the owner has it. It shows only for a dashboard that has outputs, to a person who has a destination (`Caller.destinations` or `Caller.personal_destinations`).

Before: an editor could `view`, `edit` and `restore`. After: `view`, `edit`, `restore` and `send`. To refuse it, give your own `artifact_levels`, or remove `send` in `Policy.actions`.
