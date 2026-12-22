### Changed: `onRetry` of the chat kit is gone

An answer that ended has no **Retry** any more. The kit shows its own under the last answer when an error or Stop cut
it, and asks its question again in its place. `createChat` refuses `onRetry`, with a message.

| Before | After |
|---|---|
| `createChat(root, { onRetry(message) { ... } })` | remove `onRetry`: nothing to declare |
