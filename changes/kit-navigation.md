The chat kit: a sidebar that behaves the same in every view, closing an artifact goes back to what opened it, and a
question survives a reload.

### Added

- The sidebar of the chat kit hides and shows the same way in every view (the thread, its panel, an artifact alone):
  **Hide sidebar** at its top, **Show sidebar** first in the header of the view, Ctrl+B (Cmd+B on a Mac). The choice
  is kept in `localStorage` (`<storageKey>-sidebar`).
- `onSidebar(open)`, `chat.sidebarOpen` and `chat.sidebarButtonHtml(which)`: the same for the sidebar of a host
  (`sidebar: false`), its own pages included.
- `chat.refresh()` asks the queries of the dashboard shown again, with the `body` of now. The visuals of the thread
  stay frozen: they are the figures the model read.
- `create_chat_app(page=...)`: the page of the host (its HTML, or a function of the request), served wherever the kit
  serves its own.
- With `save`, a question is saved as soon as it is asked: a reload during the answer shows it with « The answer was
  interrupted » and **Retry** (`texts.interrupted`).

### Fixed

- Back, Forward and `chat.navigate` to a page of the host leave the artifact alone: `onWide(false)` is called before
  `onRoute(url)`.
- Two saves of one conversation are sent one after the other: a slow one is never written over a later one.

### Changed: closing an artifact alone goes back to what opened it

| Before | After |
|---|---|
| its conversation, else the last one loaded | with `history`, the entry that opened it, as Back: a page of the host, a conversation, its panel; opened by its address, as before |

### Changed: the sidebar stays in the artifact alone

| Before | After |
|---|---|
| the artifact alone hides the sidebar of the kit | the sidebar stays as the person left it |
| a host folds its sidebar in `onWide`, and puts its button in `chat.header` | `onSidebar(open)`, and `chat.sidebarButtonHtml()` in its own pages; remove yours from `chat.header` |
| classes `bic-chat-sidebar-open`, `bic-chat-sidebar-close`; `data-action="toggle-sidebar"` | `.bic-sidebar-button`, `data-bic-sidebar="show"` or `"hide"` |

### Changed: `onSave` is called twice for an exchange

| Before | After |
|---|---|
| `onSave(conversation)` after each answer | when the question is asked, then after its answer |

### Changed: `create_chat_app` serves its page at every address a browser opens

| Before | After |
|---|---|
| an unknown address under the app: 404 | the page (`Accept: text/html`), except under `api/`, `static/` and `bundle/` |
| a host declares its page on `/`, `new`, `chat/{id}`, `artifact/{id}` and its own paths before the mount | `create_chat_app(page=...)` |
