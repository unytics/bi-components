### Added

- The page of a new conversation in the chat kit: a greeting, the composer in the middle and the three most recent
  artifacts of the person, each opened alone, over a tinted ground. From the first question, the thread takes its place
  and the composer goes back to the bottom. `recentArtifacts: false` leaves the cards out; `onViewArtifacts()` adds
  **View all**, for a host with a page of the artifacts. The words, in `texts`: `greeting` (with the name of the person,
  if you like), `newPlaceholder`, `recentArtifacts`, `viewArtifacts`. The colours, in CSS: `--bic-chat-new-ground` and
  `--bic-chat-tint-1`, `-2`, `-3`.
