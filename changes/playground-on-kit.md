The playground of the documentation is now a host of the chat kit, built with its public bricks only: its server
mounts `create_chat_app` (api/settings, api/queries, api/artifacts/{id}, api/skills, the library under `static/`)
after its own page and `api/ask`, and its page is `createChat` with `sidebar: false`, `createClient` and the cards, in
a shell of its own, every request through one `request` function. Its library moves from `playground/bi/` to
`playground/static/`.

### Added

- `caller(request)` of `create_chat_app` reads what the page sent with a question or the queries of its panel, on
  api/ask and api/queries: `request.state.body` (the JSON body, as `body` of `createChat` gives it: a viewer, an
  engine). A choice of the page, checked like any input, never a proof of who is asking.
- `GET api/skills/{id}` gives the `actions` of the skill for whoever asks (`["edit", "delete"]` for one of theirs),
  as the list does.
- `client.queries(queries, { artifact, body, signal })` of `createClient`: `POST api/queries` through the `request`
  function of the page, for a panel that asks its own way (`resolveQuery`).
- `textHtml`, `artifactsOf` and `escapeHtml` of `bi-components/chat` are documented public bricks (a markdown text as
  safe HTML, the dashboards of a conversation, escaping).

### Fixed

- `LayeredSkillStore.actions(SkillSummary.of(skill))` gave no action: it now gives those of the layer that holds the
  skill, and `list()` gives each summary with the actions of its layer.
