### Added

- Several quotas per person, a day and a month for instance: `Policy.chat_quota` returns a `Quota` or a list of them, each with its `label`. A question is refused as soon as one is reached, with its `message` (of several, that of the last to start again). The page shows the most used under the composer.
- `quotaHtml(quotas, { texts, lang })`: a round gauge and a bar per quota with the date it starts again, for the account menu of your shell.

### Fixed

- A new version of an artifact opens in the panel even when the conversation has another artifact, first saved after it. `artifactsOf` gives last the artifact saved last.

### Changed: `api/quota` and `chat.client.quota()` give a list

``` js
// Before
const quota = await chat.client.quota();              // { percent, exceeded, resets_at }, or null

// After
const quotas = await chat.client.quota();             // [{ label, percent, exceeded, resets_at }], [] without a quota
```

`GET api/quota` answers `{contract, quotas: [...]}` in place of `{contract, quota}`. In Python, `quota.check()` is gone: an `api/ask` of yours calls `check_chat_quota(person)`, which reads the policy and checks every quota.
