### Added

- **Artifacts and skills are shared**: an owner, people and groups, each at a level your application declares, and a transfer to another owner. **Share** is in the frame of an artifact and on the page of a skill, when the policy allows it. See [Policy](docs/reference/python/artifacts.md#policy).
- **One policy decides** (`Policy`, given in `Caller(policy=..., groups=...)`): what each person may do (`actions`), with whom an object may be shared (`validate_share`), what may be saved (`validate_save`), and the directory of the people and the groups (`directory`). The tools of the model and the routes of the chat kit all go through it, and your own pages may too: `ArtifactAccess(caller)`, `SkillAccess(caller)`.
- **The versions of an artifact**: who saved each and when, in a window of its frame, and **Restore**, which saves an older one again as the latest. Routes `GET` and `POST api/artifacts/{id}/versions`; `store.history(id)`.
- **Two people who change the same artifact**: `save(artifact, expected_version=...)` raises `Conflict` when another version was saved since; the page says who changed it and when, and the model receives the latest HTML to make its change on it.
- The end-to-end tests check that a sandboxed dashboard sends nothing out by a download, a link clicked, a refresh, a ping or a prefetch either, in the three browsers, with a server that would receive it.

### Changed: `Policy.actions` replaces `actions` of the stores

A store keeps, it decides nothing any more. A subclass of `ArtifactStore` or `SkillStore` that defines `actions` is refused with a `TypeError`. A folder per person is no longer needed: one store serves everyone, and each sees what they own and what is shared with them. **An artifact whose owner is not the `user` of the `Caller` is no longer seen by them**: check that both are the same text (an email, an id).

```python
# before
class Mine(MyStore):
    def actions(self, summary):
        return ("edit", "delete") if summary.owner == self.user else ()

Caller(rights=rights, user=user, artifacts=Mine(user))

# after
class CompanyPolicy(Policy):
    def actions(self, person, obj):
        return self.every(obj) if "admins" in person.groups else super().actions(person, obj)

Caller(rights=rights, user=user, groups=groups, artifacts=MyStore(), policy=CompanyPolicy())
```

- To share its objects, a store of yours writes `read_sharing(id)` and `write_sharing(id, sharing)`; without them, it works and nothing is shared. A store with a read-only part says it with `writable(id)`.
- `actions` of an artifact and of a skill now hold `view`, and `restore`, `share` and `transfer` when allowed: before, `["edit", "delete"]`. The summaries of a store have empty `actions`, and their `shares`; those of `ArtifactAccess` and `SkillAccess` have both.
- `.index.json` of the stores in a folder has a new format: it is rebuilt from the files.

### Changed: the versions of an artifact are objects

`GET api/artifacts/{id}` gives `"versions": [{"version": 1, "author": "ana@example.com", "created_at": "..."}]`; before, `[1]`.

### Changed: `save_artifact` asks `expected_version`

A new version of an artifact gives the version it was written from: `save_artifact(title, html, artifact="...", expected_version=2)`; without it, it is refused with the number of the latest version. A model reads it in the description of the tool: only a call written in your code changes.

### Changed: the renderer of the outputs no longer receives the environment of the server

Of the variables of your server, `render` gives its renderer `PATH`, `LD_LIBRARY_PATH`, `SYSTEMROOT`, `TEMP`, `TMP`, `TMPDIR` and `TZ` only. A module of `components` that read another one takes it from its attributes instead.
