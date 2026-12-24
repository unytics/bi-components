### Added

- **The recipients of a schedule, in rows**: one field holds every address of an email, with that of the person first, and each webhook has its row. **Send now**, on a row, sends to it at once and says there what became of it. The window **Send**, without `Caller.schedules`, has the same rows.
- **A webhook is added in the form** ("Add a destination"), and nothing typed is lost. The window **Destinations**, from the sidebar or `chat.openDestinations()`, still changes, shares and deletes them.

### Changed: a person sees their own sends only

`GET api/artifacts/{id}/send` gives, in `sends`, those of the caller; those of everyone need the action `manage_schedules`, as the schedules do. Without `Caller.schedules`, nobody has that action: read the `SendLog` in a page of yours to show them all.

### Changed: the texts of the recipients

In the `texts` of `createChat`, `scheduleWhat` ("What is sent, and where") is now `scheduleTo` ("Recipients"). `notAnEmail`, `byEmail`, `newDestination` and `remove` are new; `sendEmailsHint` is now "Add an address", and `noDestination` "You have nowhere to send it.".
