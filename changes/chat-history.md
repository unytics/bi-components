The chat kit gives each conversation and each artifact its own address: reload, Back and Forward bring back what was
on screen, and a link opens it.

### Added

- `createChat` keeps the address of what it shows with `history: { base }`, and opens the page on it directly: `new`,
  `chat/<id>` (as soon as the first question is sent, before the first word of the answer), `chat/<id>?artifact=<id>`
  (`&version=<n>` for a version other than the latest, `&v.<name>=` for the values of its view), `artifact/<id>` for an
  artifact alone on the whole width, with **Show conversation**. A new entry of the history for another page, the same
  entry for another state of the same page. An unknown conversation leads to a new one with a toast; an unknown
  artifact says so in the panel, or on a page of its own. The title of the tab follows (`titleSuffix`). See
  [the addresses](https://unytics.io/bi-components/reference/generative-ai/#createchat-history).
- `onRoute(url)` and `chat.navigate(url, { replace })`: the pages of a shell under the same `base` (a library, its
  tabs), with the one `popstate` listener of the kit.
- The draft of each conversation and the panels closed are kept in `localStorage` (`<storageKey>-page`, with
  `contract`), given back on reload; `chat.clearLocal()` forgets them, and the conversations of the browser, at
  sign-out.
- `conversations: { open(id) }`: a store of the host, where the kit reads a conversation by its address.
- `chat.ready`, a promise resolved once the address read at the start is shown; `parseAddress` and `formatAddress`
  for the links of a shell.
- `create_chat_app` serves its page at `/`, `new`, `chat/{id}` and `artifact/{id}`, every address in it written from
  the path of the app (`root_path`), and `GET api/settings` gives `history: {base}`: its page keeps the addresses
  without a setting. `GET api/artifacts/{id}` gives `conversation`, the conversation of the caller that holds it.
- The playground: `chat/<id>`, `artifact/<id>`, `new`, and its own pages `artifacts?tab=<output>` and `skills/<id>`
  through `onRoute` and `chat.navigate`; the addresses of before (`?c=`, `?artifact=`, `?view=`) lead there.
- Not yet: an answer still coming when the page is reloaded is lost; the page shows the conversation as last saved.

### Fixed

- `embedDashboard` writes each dashboard in a new frame before the frame is in the page: a dashboard loaded in a frame
  already in the page was a navigation that WebKit and Firefox kept in the history of the page, so Back went to the
  previous dashboard of the frame instead of what the page showed before.

### Changed: the page of `create_chat_app` keeps the address of what it shows

`GET api/settings` now gives `history: {base}`, and the page spreads it into `createChat`: the address changes with
the conversation and the artifact shown. A page of a host that spreads these settings gets the same; to keep the
address as it was, drop it.

| Before | After |
|---|---|
| `createChat(root, { api: 'api', ...settings })`, the address unchanged | the same: `new`, `chat/<id>`... under `base`; `{ ...settings, history: false }` for none |
| `GET api/settings`: `visual.components` = `bundle/<name>`, relative to the page | `/<path of the app>/bundle/<name>`, from the path of the app |
| a shell of a host on `/` only | on `/`, `new`, `chat/{id}` and `artifact/{id}`, its addresses written from the path of the app |

### Changed: `onOpen` is no longer called during `createChat`

`createChat` opened its first conversation before it returned, and called `onOpen` with it, even an empty one. Now
`onOpen` is called after `createChat` returned (`chat.ready`), and never for the new conversation it starts with; with
`conversation`, once, for it.

| Before | After |
|---|---|
| `onOpen(conversation)` during `createChat`, with the new empty conversation | after `createChat` returned, only for a conversation with messages (`chat.ready` resolves once the start is shown) |

### Changed: `sidebar.storageKey` is now `storageKey`, a prefix

The `localStorage` keys of the kit share one prefix, `storageKey` (`bic-chat` by default): `<storageKey>-conversations`
(the conversations kept in the browser) and `<storageKey>-page` (the drafts, the panels closed). `createChat` refuses
`sidebar.storageKey`, with what to write.

| Before | After |
|---|---|
| `sidebar: { storageKey: 'my-key' }` | `storageKey: 'my-prefix'` (keys `my-prefix-conversations`, `my-prefix-page`) |

### Changed: an artifact alone is shown on the whole width

An artifact in no conversation on screen (`showArtifact`, the artifacts of the sidebar) opened in the panel beside the
conversation; it is now alone on the whole width, the sidebar hidden, with **Show conversation** when the server
names its conversation, and closing it goes back to the conversation of before. **Expand** opens the same view
(`artifact/<id>` with `history`); `setWide(false)` goes back. A conversation opened is scrolled to its last exchange,
no longer to its top.

| Before | After |
|---|---|
| `showArtifact(id)` of another conversation: the panel, beside the conversation on screen | the artifact alone, on the whole width; the panel's close button goes back |
| **Expand**: the panel wider, its conversation hidden | the artifact alone (a new entry of the history), **Show conversation** to come back |
| `mountArtifactPanel(...).show(artifact, versions)` | `show(artifact, versions, empty)`: `empty`, `{ title, text }` while no artifact is shown |

### Changed: the addresses of the playground

| Before | After |
|---|---|
| `playground/?c=<id>` | `playground/chat/<id>` |
| `playground/?artifact=<id>&version=<n>` | `playground/artifact/<id>?version=<n>` |
| `playground/?view=artifacts&output=<kind>` | `playground/artifacts?tab=<kind>` |
| `playground/?view=skills&skill=<id>` | `playground/skills/<id>` |

The addresses of before are redirected to those of now. `save_artifact` of the playground answers `artifact/<id>`.
