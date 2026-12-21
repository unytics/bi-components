The chat kit is now a set of public bricks a host builds its own page with: the thread and the panel (`createChat`),
a client of the routes (`createClient`), the cards of artifacts and skills, and every word in `texts`. The page of
`create_chat_app` is built with the same bricks, and each of its routes has a written contract, `api/ask` first.

### Added

- `createChat(root, { request })`: one function for every request of the page (the thread, the list, the panel's
  conversations), to add the headers or the settings of a host in one place; `defaultRequest` is the one it wraps.
- `createClient({ api, request })`: the routes of `create_chat_app` from a page of your own: list, open, save, rename
  and delete the conversations; list and open the artifacts and the skills; `settings()`; `ask()`.
- `createChat(root, { save, onSave })`: keep the conversations without the sidebar of the kit, and know when one is
  saved; `chat.openConversation(id)`, `chat.showArtifact(id, version)`, `chat.client` and `chat.conversations` to
  drive the thread from the shell of the host.
- `GET api/settings` of `create_chat_app`: `{contract, title, models, note, visual, dashboard}`, what its page gives
  `createChat` (the address and the manifest of the bundle included), so that a page of yours reads the same.
- `GET api/artifacts/{id}?version=`: one version of an artifact.
- `artifactOutline(html)`, `thumbnailHtml(outline)`, `artifactCardHtml(artifact)` and `skillCardHtml(skill)`: the
  thumbnail and the cards of the playground, with their styles in `chat.css` (`.bic-card`, `--bic-card-*`).
- `Turn.check_contract(question)` of `bi_components.agent`, for a route of your own in place of `api/ask`.
- The contract of each route of `create_chat_app`, and how to serve your own page on `/` while keeping the others.

### Changed: `labels` of `createChat` is now `texts`

The words of the panel go in `texts`, with those of the thread: every word of the page is in `texts` (the errors,
the buttons, the panel, the calls of tools), listed in `TEXTS`. `labels` throws a `TypeError` that says so.

| Before | After |
|---|---|
| `createChat(root, { labels: { preview: "Aperçu" }, texts: { send: "Envoyer" } })` | `createChat(root, { texts: { preview: "Aperçu", send: "Envoyer" } })` |

### Changed: `api/ask` carries `contract`, in the question and in the answer

The page sends `"contract": 2` with each question, and refuses an answer, or an event of a stream, of another contract
or of none; `create_chat_app` refuses a question without it (400). `sse(event)` and `Turn.to_dict()` of
`bi_components.agent` now write `contract`.

| Before | After |
|---|---|
| A route of your own reads `{question, history}` and answers `turn.to_dict()` or `sse(event)` | It calls `Turn.check_contract(body)` first (400 with its message), and answers with `turn.to_dict()` or `sse(event)`, which carry `contract` |
| A fake or a proxy writes `{"type": "done", "parts": [...]}` | `{"contract": 2, "type": "done", "parts": [...]}` |

### Changed: the conversations of the browser, and those of the server

| Before | After |
|---|---|
| `browserConversations(...).get(id)`, `.remove(id)` | `.open(id)`, `.delete(id)` |
| `serverConversations(request)` | `createClient({ api, request }).conversations` |

### Changed: the page of `create_chat_app` reads `api/settings`

Its settings are no longer written in the page: it reads them from `api/settings` with `createClient().settings()`.
A test or a page that read `visual`, `dashboard` or the names of the models in the HTML of `/` reads `api/settings`.
With one model, the page now shows its name as the status of the thread.
