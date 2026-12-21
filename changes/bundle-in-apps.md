A bundle of your own (`bi-components bundle`) now draws in the three places a model writes dashboards: the chat kit,
the interface of an MCP App and Claude artifacts. Until now the server accepted its components and these pages
loaded `bi-components.js`, which does not have them.

### Added

- `create_chat_app(..., bundle="public/bi/bi-components-acme.js")` and `python -m bi_components chat --bundle ...`:
  the app serves the bundle and the files it loads (under `bundle/`), the visuals of the thread and the panel load it
  in place of `bi-components.js`, and the server reads its manifest, beside it.
- `create_mcp_server(..., bundle_url="https://cdn.jsdelivr.net/npm/@acme/bi-components@1.0.0/bi-components-acme.js",
  components="bi-components-acme.manifest.json")`: every frame of the interface loads the bundle (its origin is added
  to the policy of the resource), `show_dashboard` checks a visual with its components, and the reference tells the
  model to write that address as the script line of a Claude artifact. claude.ai loads a script of an artifact from
  a public CDN only: publish the bundle as a public npm package.
- `create_chat_server(..., components=<the manifest of a bundle>)`: `show_dashboard` checks a visual with the
  components of the bundle the page draws with.
- The validator and `embedDashboard` know `<script src=".../bi-components-acme.js">` as the line that loads the
  library, as `bi-components.js`: accepted in a sandbox, left out of a frame. In a page of its own, the bundle adds
  `layout.css` and Inter from its folder, as `bi-components.js` does.

### Changed: the manifest of a bundle goes with the bundle

`create_mcp_server` and `create_chat_app` refuse the manifest of a bundle (a file with `builtins`) in `components=`
alone: its components were accepted and never drawn. Give the bundle with it.

| Before | After |
|---|---|
| `create_mcp_server(engine, caller=..., components="bi-components-acme.manifest.json")` | `create_mcp_server(engine, caller=..., bundle_url="https://.../bi-components-acme.js", components="bi-components-acme.manifest.json")` |
| `create_chat_app(engine, model, caller=..., components="bi/bi-components-acme.manifest.json")` | `create_chat_app(engine, model, caller=..., bundle="bi/bi-components-acme.js")` |

`bi-components bundle` names a bundle `bi-components-<name>.js` only, and refuses the names of the other files of the
library (`bi-components-host.js`, `-chat.js`, `-outputs.js`, `-duckdb.js`): `bi-components_acme.js` becomes
`bi-components-acme.js`.
