### Added

- The chat kit shows **Retry** under the last answer when an error (the model, the server, the network) or Stop cut
  it: it asks the question again in its place. A host with `onRetry` keeps its own under each answer. A query the
  model got wrong is no such error: the model reads the refusal and goes on.
