### Added

- The view of a skill in the chat kit (`skill/<id>`, `chat.showSkill(id)`) has its actions. **Use in a new conversation**
  starts one, through `onNewChat` when the host gives it, whose question begins with the skill to follow, the cursor at
  its end. **Delete**, when the `actions` of the skill hold `delete` (never in a read-only layer), asks first, calls
  `DELETE api/skills/{id}`, goes back to what opened the skill and says so. The words, in `texts`: `useSkill`,
  `skillQuestion` (`{name}`, `{id}`), `confirmDeleteSkill`, `skillDeleted`.

### Fixed

- `chat.toast(text)` shows its message when a page of the host is on screen in place of the chat (`onRoute`): it was
  hidden with the chat.
- The playground of the documentation: a page that goes away during an answer (a reload, Stop) stops the model. Its
  route `api/ask`, a synchronous generator, let it write until the end. `api/ask` of `create_chat_app` was not concerned.
- The playground opens a skill in the view of the kit, at `skill/<id>`, in place of a page of its own at `skills/<id>`.
