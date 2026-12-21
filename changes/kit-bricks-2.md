The routes of the chat kit give what a host needs for its own shell, so it writes no route of its own for them: the
metadata of a conversation, an artifact list ready for its cards, the versions of an artifact, the deletion of a
skill, and what the model receives. The playground of the documentation now uses them, and keeps none of its own.

### Added

- `metadata` of a conversation, the host's: a JSON object (at most 16 KB) sent with `PUT` and `PATCH
  api/conversations/{id}`, saved as it is, given back in the list and when it is opened (an account, a scope the
  person chose, to show and restore). The kit never reads it; it is written by the page, so `caller(request)` checks
  again what it carries. `chat.conversation.metadata` in `createChat`, kept by `savedConversation`, by
  `openedConversation` and by the conversations kept in the browser. Stored in `Conversation.metadata` (given in
  `ConversationSummary.metadata`): see below.
- `PATCH api/conversations/{id}` takes `{title}`, `{metadata}` or both.
- `GET api/artifacts` gives each artifact with its `outline` (the thumbnail, computed once when it is saved, in
  `ArtifactSummary.outline`), the `outputs` it declares (`ArtifactSummary.outputs`) and the conversation it comes
  from, `{id, title}`. The outline of the page, `artifactOutline`, stays for a dashboard not saved: a shared fixture
  checks both give the same.
- `GET api/artifacts/{id}` gives `versions`: the numbers of its versions, the first first (`[1, 2, 3]`), each what
  `?version=` takes. No second request to count them.
- `DELETE api/skills/{id}` deletes a skill in the store of the caller: 403 when its layer or store is read-only, 404
  when there is no such skill. `client.skills.delete(id)` of `createClient`.
- `GET api/model-input`: `{contract, system, tools}`, the system prompt and the tools (descriptions and input
  schemas) the model receives with each question of this caller, computed by the code of `api/ask`; no model needed.
  It shows the prompt to whoever may ask: a host that keeps it declares its own `api/model-input` before it mounts
  the app. `client.modelInput()` of `createClient`, and `model_input(server)` of `bi_components.agent`.

### Changed: `Conversation.metadata` is the application's; the history and the model are fields

`Conversation.metadata` held what the chat kit keeps (the history of the model, the model chosen). It is now the
small JSON object of the application, given in the list too (`ConversationSummary.metadata`): the kit keeps there the
`metadata` of the host (16 KB at most). The history and the model are fields of their own.

| Before | After |
|---|---|
| `conversation.metadata["history"]`, `conversation.metadata["model"]` | `conversation.history`, `conversation.model` |
| `Conversation(metadata={"history": history, "model": "Deep"})` | `Conversation(history=history, model="Deep")` |
| Saved: `{"contract": 2, ..., "metadata": {"history": [...], "model": null, ...}}` | `{"contract": 2, ..., "metadata": {...}, "history": [...], "model": null}` |
| `ConversationSummary`: no metadata | `ConversationSummary.metadata` |

A conversation saved before (no `"history"` at the top of the file) is refused when it is read (`Invalid`), with
what to move: `"metadata"."history"` and `"metadata"."model"` to `"history"` and `"model"` at the top of the file,
keeping in `"metadata"` only what your application gave it; or delete it. `FileSystemConversationStore` leaves it out
of its list, with the reason in the log. `contract` stays 2: this version names what is wrong in such a file rather
than guess, and raising it would refuse every query, answer and message between two versions for a change of the
saved conversations alone.

### Changed: the summaries of artifacts, and their index

`ArtifactSummary` has `outline` and `outputs`, and `to_dict()` gives them. The index of `FileSystemArtifactStore`
(`index.json`) has the format 2: an index of an older version is rebuilt from the files at the first read, with
nothing to do. A store of your own that writes the summaries (`set_summary`) gets them from `_summary(id)`, as before;
one that keeps them elsewhere keeps these two fields too.

### Changed: the routes of the playground

The playground serves its conversations, its dashboards, the deletion of skills and « How it works » with the routes
of the kit:

| Before | After |
|---|---|
| `GET api/me/conversations`, `GET`/`PUT`/`PATCH`/`DELETE api/me/conversations/{id}`, its engine and source in the body | `api/conversations` and `api/conversations/{id}` of the kit, the engine and the source in `metadata` |
| `GET api/me/artifacts` | `GET api/artifacts` |
| `DELETE api/me/skills/{id}` | `DELETE api/skills/{id}` |
| `GET api/model-input`, `{system_prompt, tools}` | `GET api/model-input` of the kit, `{contract, system, tools}` |

A conversation it kept before shows no « from … » in the list (its source was outside `metadata`).
