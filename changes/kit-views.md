### Added

- `chat.showSkill(id)` of the chat kit: a skill in a view of its own.
- `lang` in the settings of `createChat`, and `create_chat_app(lang="fr")` for the page of the kit: the language of the
  visuals and of the dashboards. Without it, that of the page (`<html lang>`); it was always English.
- Ctrl+B (⌘B on a Mac) shows and hides the sidebar of the chat kit when it is pressed in a dashboard or a visual too.
  `embedDashboard` takes `onSidebarKey` for a page of your own: the frame sends this key only, and only when asked.
- `format="revenue:eur"` on a `<score-card>` or a `<bi-value>` of the measure `revenue`: its name first, as in a chart or
  a table.

### Fixed

- The HTML of a dashboard in a chat page no longer carries the `<script>` line that loads the library, of the version of
  the day: the instructions of the model do not ask for it, `save_artifact` does not keep it, and the **Code** tab (and
  **Copy**) shows the dashboards saved before without it. The Claude artifacts keep it: they need it.

### Changed: a saved artifact always opens alone

`chat.showArtifact(id, version)` and the list of artifacts of the sidebar open the artifact alone, on the whole width, at
`artifact/<id>`. An artifact of the conversation on screen opened in its panel, the list opened its conversation first.
**Show conversation** opens the conversation that holds it. A click on its card in the thread still opens it in the
panel.

| Before | After |
|---|---|
| `chat.showArtifact(id)`, for the panel beside the conversation | `chat.navigate('chat/<conversation>?artifact=<id>')`, or `chat.setPanel(true)` for the last one |
| `openConversation(...)` then `showArtifact(id)`, from a list of your own | `chat.showArtifact(id)` |

### Changed: a skill is a view of the chat kit, no longer a dialog

A skill of the sidebar opens in place of the conversation, the sidebar beside it, at its own address, `skill/<id>`: Back,
Forward, a reload, **Show sidebar** and Ctrl+B work as in the other views. `skill/<id>` under the `base` of the history
is now an address of the kit: a page of yours there no longer comes to `onRoute`, give it another address. In your
CSS, `.bic-chat-skill` is a `<section>` of the chat, no longer a `<dialog>`.

### Changed: a format a key figure cannot read is refused

`validate`, `show_dashboard` and `save_artifact` refuse a `format` of `<score-card>` or `<bi-value>` that is neither a
format, a currency nor a spreadsheet pattern, or that names another measure. The figure showed an error or no format.

| Before | After |
|---|---|
| `<score-card measure="revenue" format="euros">` | `<score-card measure="revenue" format="eur">` |
| `<score-card measure="revenue" format="orders:int">` | `<score-card measure="revenue" format="int">` |
