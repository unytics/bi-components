# Workflows

## `tests.yml`: checks on every pull request, and every week

Each commit is tested once, on its pull request: `tests.yml` does not run again when it lands on `main` (no `push` trigger). Unit tests, the tests of the Python package (`python/tests`, which read the same `tests/fixtures/` as the unit tests; on Python 3.10, the oldest it supports, and 3.13) and of the example server (`docs/examples/server`: the playground and the MCP server), a strict build of the site, and the browser tests in Chromium, Firefox and WebKit (the engine of Safari).

The Docusaurus site of the examples ([`docs/examples/docusaurus`](../../docs/examples/docusaurus)) has no lock file: `npm install` takes the latest versions its `package.json` allows (`~` on Docusaurus: patches only), as a new site does. The job `apps` builds and tests it only when a change touches it or the library (`src/`, `packages/react/`, the build of `dist/`), and every Tuesday (`schedule`): a breaking release of one of its dependencies shows in that weekly run, not in an unrelated pull request. Run it by hand with **Actions > Tests > Run workflow**.

On a pull request, the job `changes` says what it touches, and the jobs skip what it cannot break: a change of the pages of the site only (outside `docs/examples/`) runs `unit`, `python` and `docs`; a change of Python only (`python/`, the server, Streamlit, Open WebUI and MetricFlow examples) skips the JavaScript browser tests (`browsers`, `evals`) and `supabase`. Every wheel is built when `python/` or the renderer changes (on one Linux machine, the Linux x64 one tested in a container), the pure wheel only otherwise: the test of each wheel on a machine of its platform waits for the weekly run, so that no pull request waits for macOS or Windows runners. The weekly run (Tuesdays, on `main`) and a run by hand run everything: each wheel tested on its platform, the Docusaurus site with the latest versions of its packages, and the live test of the dbt Semantic Layer (`dbt-live`, which a pull request cannot run: the secrets of the environment `live-tests` are for `main` only). `release.yml` tests the commit of the release and builds every wheel, on Linux only. No check is required to merge, and a skipped job counts as passed.

Two pull requests merged one after the other were each tested without the other: a break that only shows when both are on `main` is caught by the tests of the next release (job `prepare`), or by the weekly run.

## `release.yml`: publish a version

Releases are made on purpose, not on every push to `main`, and need no pull request: in the Actions tab, **Release > Run workflow** on `main`, with the version (for instance `1.3.1`). Between releases, `package.json` keeps the last released version, and each pull request writes its entry of the changelog in a fragment, `changes/<topic>.md` ([`changes/README.md`](../../changes/README.md)).

Nothing reaches `main`, no tag is pushed and nothing is published until the commit of the release has passed every check, its wheels included.

The job `prepare`, on the head of `main`:

1. sets the version everywhere it is written (`node scripts/bump_version.mjs <version>`: `package.json`, the lock files, the addresses of the docs, the code that pins it; never the files of `tests/`, whose fixtures hold versions of their own), and fails if the old version is left in a place it does not know. The unit test of the script rehearses the bumps to the next patch, minor and major on every pull request, so such a place fails there, not on the day of the release;
2. assembles the fragments into the section `## <version> (<date>)` of `CHANGELOG.md` and deletes them (`node scripts/assemble_changelog.mjs <version> <date>`); no fragment, no release;
3. commits `Release <version>` as `github-actions[bot]`;
4. pushes the commit to a branch of its own, `release/<version>`, not to `main`. That takes a few seconds: nothing is tested yet.

Then two jobs start from that commit at once, side by side:

- `tests` runs the unit tests, builds `dist/` and runs the tests of the Python package. `tests.yml` does not run on that commit (no pull request, and a push with the `GITHUB_TOKEN` starts no workflow): this job is its test. Then it packs the npm package from the `dist/` the tests ran on (`npm pack`): the very file published on npm;
- `wheels` builds every wheel of that commit on one Linux machine (`wheels.yml`, with `ref`; see below), checks them and tests the pure one and the Linux x64 one, with no macOS or Windows runner to wait for.

The job `release` waits for both. It first checks what it will publish: the npm package and the eight files of the Python package at the version, and every file of `dist/` the wheels carry the same bytes in the npm package. Then:

- moves `main` to the commit of the release (with the `GITHUB_TOKEN`: `main` has no branch protection). The commit is one step ahead of the `main` it was bumped from, so this is a fast-forward; if `main` moved during the run, nothing is pushed or published: run the workflow again (**Run workflow**, or **Re-run all jobs**; not **Re-run failed jobs**, which keeps the old commit), which bumps from the new `main`;
- pushes the tag `v<version>` on it;
- publishes the package `bi-components` on npm, the tarball the job `tests` packed (`npm publish <tarball>`: no script runs, nothing is built again), with `dist/` (`bi-components.js`, `bi-components-host.js`, and `echarts.js` and `ssf.js`, which `bi-components.js` loads from its folder), served by jsDelivr at `https://cdn.jsdelivr.net/npm/bi-components@<version>/dist/bi-components.js`. No token: npm trusts this workflow (Trusted Publishing, set on npmjs.com in the settings of the package), and attaches provenance to the version;
- publishes the Python package `bi-components` on PyPI (`pip install bi-components`) with [uv](https://docs.astral.sh/uv/) (`uv publish`). No token either: PyPI trusts this workflow (Trusted Publishing, set on pypi.org in the settings of the project). The package takes its version from `package.json` (one number for npm and PyPI) and carries `dist/bi-components.js`, `dist/bi-components-host.js`, `dist/echarts.js` and `dist/ssf.js`. What is published is what the job `wheels` built: the source distribution, the pure wheel and the six platform wheels;
- creates the GitHub release on the tag `v<version>`, with the section of the changelog as notes. The tag also serves the modules of `src/`: `https://cdn.jsdelivr.net/gh/unytics/bi-components@v<version>/src/...`;
- starts `publish-docs.yml`, `deploy-example-apps.yml` and `deploy-streamlit-and-cube.yml` on `main` (the push of the release started none), once the version their pages point to is on npm;
- deletes the branch `release/<version>`.

A run that failed can be run again with the same version:

- the tag exists (a run that failed while publishing): nothing is bumped, the run takes the commit of the tag and publishes what is missing; each publication skips what is already published (a version on npm, files on PyPI, a release);
- `main` is already at the version (a run that failed between moving `main` and pushing the tag): the same, from the commit that set the version, which is then tagged;
- otherwise (a run that failed in its tests, in a wheel, or because `main` moved), even when `release/<version>` exists: the version is bumped again from the head of `main`, and `release/<version>` is overwritten, so a fix merged on `main` meanwhile is in the release. To retry only a job that failed by chance, **Re-run failed jobs** keeps the same commit, still on `release/<version>`, and the npm package and the wheels built for it.

To build the Python package by hand, from the root of the repository: `npm ci && npm run build`, then `uv build python`. The files are in `python/dist/`.

## `wheels.yml`: the wheels, all built on Linux

Called by `tests.yml` and `release.yml`. The pure wheel (`py3-none-any`) carries the renderer of `bi_components.outputs` as one script, run by the system's `node`; each platform wheel carries it as one executable, a Node single executable application, and needs no Node: `manylinux_2_28_x86_64`, `manylinux_2_28_aarch64`, `macosx_11_0_arm64`, `macosx_11_0_x86_64`, `win_amd64`, `win_arm64`.

All of them are built by one Linux x64 job, `build`, as on a base image we only copy our files onto:

1. The base: the official Node binaries of nodejs.org for the six platforms, at one version pinned in [`scripts/node_binaries.json`](../../scripts/node_binaries.json) with the sha256 of each archive. The build checks those sha256 (the archives are kept in the cache of Actions, keyed on that file). To update Node, a person runs `node scripts/update_node_binaries.mjs <version>`: it downloads `SHASUMS256.txt` of the release, checks its signature with `gpgv` against the keys of the people who release Node ([nodejs/release-keys](https://github.com/nodejs/release-keys)), and writes the file. Keep the version line the tests run on (`node-version: 22`); the macOS tag (`macosx_11_0`) is the minimum macOS of those binaries.
2. The blob: `node scripts/build_renderer.mjs --targets` bundles the renderer, makes the blob of the single executable application once, with the pinned Node of the machine and without snapshot nor code cache (the only blob Node's documentation says can run on another platform), and injects it into a copy of each official binary with postject (ELF, PE and Mach-O), the six side by side. The macOS executables are then signed again, ad hoc, by [rcodesign](https://github.com/indygreg/apple-platform-rs) (apple-codesign: the official build of its release for Linux x64, pinned in [`scripts/rcodesign.json`](../../scripts/rcodesign.json) with its sha256, the one the `SHA256SUMS` of the release lists, checked at every build and kept in the cache with the Node archives; elsewhere, `RCODESIGN` names the one to run): macOS on arm64 runs no binary without a valid signature, and the injection breaks Node's. The signature is ad hoc and without the hardened runtime, as `codesign --sign -` makes it on a Mac. The Windows executables keep the Authenticode signature of `node.exe`, which the injection invalidates: Windows runs them as unsigned programs, as before.
3. The wheels: `python scripts/build_wheels.py wheelhouse` builds the source distribution and the pure wheel (`python -m build`), then makes one wheel per platform from the pure wheel, side by side: its files as they are, the executable of that platform in place of the bundle, the tag of `WHEEL` and the `RECORD` written again. It reads each wheel back and fails when a wheel is over 95 MB (PyPI takes 100 MB per file), lacks a built file of the library, or when a platform wheel is not exactly the pure wheel and its executable: every other file with the same bytes, `RECORD` and `WHEEL` of `.dist-info` aside, the executable the very bytes built for its platform, and a `RECORD` that lists every file with its sha256 and size.

Then the pure wheel is tested with the system's `node`, and the Linux x64 one in a container without Node (`python/tests/wheel_smoke.py`). In the weekly run and by hand, the job `machines` also installs each other wheel on a machine of its platform (`ubuntu-24.04-arm`, `macos-latest`, `macos-15-intel`, `windows-latest`, `windows-11-arm`) and runs the same test, with `node` taken off the `PATH`. A pull request and a release never wait for those runners.

On Alpine (musl), no platform wheel applies: pip installs the pure wheel, which needs Node (`apk add nodejs`) to render outputs.

## `publish-docs.yml`: documentation site

Builds the site with mkdocs (`mkdocs.yml` at the root, pages in [`docs/`](../../docs)) and pushes it to the `gh-pages` branch, on every push to `main` that touches `mkdocs.yml`, `docs/`, `src/` or the build (`scripts/build.mjs`, `scripts/mkdocs_hooks.py`, `package.json`, `package-lock.json`). No setup is needed: GitHub Pages serves that branch at `https://unytics.io/bi-components/`.

It also builds the React, Vue and SvelteKit apps of the examples the site runs with Vite (`npm run build:apps`), one of the two sources of each framework, which the site serves at `/bi-components/examples/react-sandbox/`, `/bi-components/examples/vue-static/` and `/bi-components/examples/svelte-static/` (the Worker redirects their former addresses, `/examples/react/` and so on), and the Docusaurus site of the examples, served at `/bi-components/examples/docusaurus/` (on every deploy, with the latest versions its `package.json` allows). The React sandbox app calls the API of the playground at `../playground/api/queries`: the same address on `unytics.io`, through the Worker below.

`docs/src` is a link to [`src/`](../../src) and `docs/dist` to `dist/`, built by the workflow: the modules are published with the site at `/bi-components/src/`, and the built files at `/bi-components/dist/` (`bi-components.js`, `bi-components-host.js`, `echarts.js`, `ssf.js`).

Once GitHub Pages serves the new version, the workflow purges everything under `unytics.io/bi-components` from the Cloudflare cache, so visitors get it at once. The purge uses the secrets `CLOUDFLARE_PURGE_TOKEN` (a token that can only purge the cache of `unytics.io`, created and rotated by [unytics/terraform](https://github.com/unytics/terraform), `cloudflare/purge_tokens.tf`) and `CLOUDFLARE_ZONE_ID` of the GitHub environment `deploy`, which only `main` may use (the job declares it with `deployment: false`: no deployment record). Terraform writes them (`github/cloudflare_purge.tf`). Without them the site is still published and the step only shows a warning.

## `deploy-streamlit-and-cube.yml`: the Streamlit example and Cube on Cloud Run

Builds two images and deploys each as its own Cloud Run service, on every push to `main` that touches them or the Python package (`python/`), which the Streamlit image installs. It can also be started by hand from the Actions tab, on `main`.

| Service | Image | Address on `unytics.io` |
|---|---|---|
| `bi-components-streamlit-example` | [`docs/examples/streamlit/Dockerfile`](../../docs/examples/streamlit/Dockerfile) (BI Components from the build the Python package carries) | `/bi-components/examples/streamlit/` |
| `bi-components-cube` | [`docs/examples/cube/Dockerfile`](../../docs/examples/cube/Dockerfile) | `/bi-components/examples/cube-api` (the REST API the page `examples/cube/` calls) |

The Streamlit service keeps the name it was created with, so that no orphan service is left behind (the example was `streamlit-basic`: its former address, `/bi-components/examples/streamlit-basic/`, redirects to `/bi-components/examples/streamlit/`); it keeps each visitor's session in memory, over a WebSocket: one instance, with session affinity. The playground is served by the example server of `deploy-example-apps.yml`. The playground once served by Streamlit is gone; its former address, `/bi-components/examples/playground-streamlit/`, redirects to the playground.

A Cloudflare Worker, [`cloudflare/worker.js`](cloudflare/worker.js), forwards each of these addresses, and those of the example applications below, to its service (WebSockets included) and redirects the addresses that moved: `/static_bi*` (former name of the project), `/bi-components/docs*` (the site used to live under `/docs/`), and the examples that were renamed or removed. Other pages under `/bi-components/examples/` pass through to the static site. The Worker (`bi-components-router`), its routes and its variables (the address of each Cloud Run service) are deployed by [unytics/terraform](https://github.com/unytics/terraform) (`cloudflare/bi_components.tf`), from `worker.js` at a commit set in its `main.tf`: to deploy a change of `worker.js`, or the address of a new service, merge it here, then change that commit (and the list of services, `gcp/unytics/bi_components.tf`) in a pull request of unytics/terraform. The deploy workflows only test it (`tests/router_worker.test.mjs`); this repository holds no Cloudflare token that can write.

Cloudflare keeps nothing these services answer: the Worker asks the cache to bypass every request it forwards (a zone cache rule would otherwise keep, for instance, the playground's `api/config` for 2 hours after a deploy, whatever the service says), and the answers of APIs (`api/` of the playground, `_stcore/` of Streamlit, the whole of `cube-api/`) are sent with `Cache-Control: no-store`. The static site keeps the cache rules of the zone. After the deploy, each workflow purges its applications (here the Streamlit example and Cube; the playground and the MCP endpoint in `deploy-example-apps.yml`) from the Cloudflare cache, under `unytics.io` and under the address of each service (a `fetch()` from a Worker is cached under the address it fetches). It uses the same `CLOUDFLARE_PURGE_TOKEN` as `publish-docs.yml` (environment `deploy`, which both deploy jobs declare); without it, the step only warns.

GitHub authenticates to Google Cloud with **Workload Identity Federation**: no key is stored in GitHub, and only workflows of this repository running on `main` can deploy.

### One-time setup

**1. Google Cloud.** Open [Cloud Shell](https://shell.cloud.google.com), set the two variables at the top, and paste the whole block. It is safe to run again: what already exists is kept.

```bash
(
  PROJECT_ID=unytics            # Google Cloud project
  REGION=europe-west1           # Cloud Run and Artifact Registry region
  GITHUB_REPO=unytics/bi-components

  set -eu
  # The numeric ID of the repository does not change when the repository is renamed
  GITHUB_REPO_ID=$(curl -fsSL "https://api.github.com/repos/$GITHUB_REPO" | python3 -c 'import json, sys; print(json.load(sys.stdin)["id"])')
  gcloud config set project "$PROJECT_ID"
  PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
  DEPLOYER="bi-components-deployer@$PROJECT_ID.iam.gserviceaccount.com"
  RUNTIME="bi-components-runtime@$PROJECT_ID.iam.gserviceaccount.com"
  # IAM is eventually consistent: a service account created a few seconds ago may not be visible yet
  retry() { for attempt in 1 2 3 4 5 6; do "$@" && return 0; echo "Not ready yet, retrying in 10 s ($attempt/6)"; sleep 10; done; return 1; }

  echo "== APIs"
  gcloud services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com

  echo "== Image repository"
  gcloud artifacts repositories describe bi-components --location="$REGION" >/dev/null 2>&1 \
    || gcloud artifacts repositories create bi-components --repository-format=docker --location="$REGION" --description="BI Components examples"

  echo "== Service accounts"
  gcloud iam service-accounts describe "$RUNTIME" >/dev/null 2>&1 \
    || gcloud iam service-accounts create bi-components-runtime --display-name="BI Components playground runtime (no role)"
  gcloud iam service-accounts describe "$DEPLOYER" >/dev/null 2>&1 \
    || gcloud iam service-accounts create bi-components-deployer --display-name="BI Components GitHub deployer"

  echo "== Deployer permissions"
  retry gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOYER" --role=roles/run.admin --condition=None --quiet >/dev/null
  retry gcloud artifacts repositories add-iam-policy-binding bi-components --location="$REGION" --member="serviceAccount:$DEPLOYER" --role=roles/artifactregistry.writer --quiet >/dev/null
  retry gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --member="serviceAccount:$DEPLOYER" --role=roles/iam.serviceAccountUser --quiet >/dev/null

  echo "== GitHub Actions identity (main branch of $GITHUB_REPO only)"
  gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 \
    || gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
  MAPPING="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref"
  CONDITION="assertion.repository_id == '$GITHUB_REPO_ID' && assertion.ref == 'refs/heads/main'"
  if gcloud iam workload-identity-pools providers describe bi-components --location=global --workload-identity-pool=github >/dev/null 2>&1; then
    gcloud iam workload-identity-pools providers update-oidc bi-components --location=global --workload-identity-pool=github --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  else
    gcloud iam workload-identity-pools providers create-oidc bi-components --location=global --workload-identity-pool=github --display-name="$GITHUB_REPO" \
      --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  fi
  retry gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --role=roles/iam.workloadIdentityUser --quiet >/dev/null \
    --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$GITHUB_REPO_ID"

  echo
  echo "== Done. GitHub repository secrets:"
  echo "GCP_PROJECT_ID=$PROJECT_ID"
  echo "GCP_REGION=$REGION"
  echo "GCP_WORKLOAD_IDENTITY_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/bi-components"
  echo "GCP_SERVICE_ACCOUNT=$DEPLOYER"
)
```

What it creates:

| Resource | Name | Purpose |
|---|---|---|
| Artifact Registry repository | `bi-components` | Docker images |
| Service account | `bi-components-runtime` | Identity of the running app. No role: the app needs no Google Cloud access. |
| Service account | `bi-components-deployer` | Used by the workflow. Cloud Run Admin on the project, Artifact Registry Writer on the repository, Service Account User on the runtime account. |
| Workload identity pool / provider | `github` / `bi-components` | Lets GitHub Actions act as the deployer, for this repository and branch `main` only |

**2. GitHub.** Add the four lines printed at the end as repository **secrets** (Settings > Secrets and variables > Actions > Secrets).

**3. Cloudflare.** Nothing to set up here: the Worker `bi-components-router` is deployed by unytics/terraform, and the secrets of the cache purge (`CLOUDFLARE_PURGE_TOKEN`, `CLOUDFLARE_ZONE_ID`, environment `deploy`) are written by it.

The workflow reads four repository secrets; they appear as `***` in the run logs.

**4. Deploy.** Push to `main`, or start the workflow by hand.

**5. Contact button (optional).** The "New chat" dialog of the playground has a contact button. It leads to `CONTACT_URL` (label: `CONTACT_LABEL`), two values set at the top of `deploy-example-apps.yml` and passed to the example server; when `CONTACT_URL` is empty, the button leads to the issues of the repository.

**6. The dbt Semantic Layer (optional).** The "Measures engine" choice of the playground offers the dbt Semantic Layer when the secret `bi-components-runtime-dbt-sl-token` of Secret Manager (created by unytics/terraform; its value, a service token with the "Semantic Layer Only" and "Metadata Only" permissions, added by hand as a version) and the repository secret `DBT_SL_ENVIRONMENT_ID` exist, and `DBT_SL_HOST` for an account outside the US (`emea`, `au`, or its host). The dbt project of that environment must be `docs/examples/metricflow`, or have its names. `deploy-example-apps.yml` passes them to the example server, the token through `--update-secrets` (Cloud Run reads it as `bi-components-runtime`), never as a plain variable; until the secret has a version, a repository secret `DBT_SL_TOKEN` is still passed as before, with a warning. The live test of `tests.yml` (job `dbt-live`, in the weekly run and by hand, on main) reads `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` from the GitHub environment `live-tests`; without them, the choice is shown disabled and the deploy goes on. Each metric queried is billed by dbt. See [the guide](../../docs/reference/semantic-layers.md#dbt-semantic-layer).

**7. Only through the Worker.** Each service also answers at its own Cloud Run address (`*.run.app`). unytics/terraform generates a secret, `bi-components-runtime-origin-auth` in Secret Manager (read by `bi-components-runtime` only), which is also the secret `ORIGIN_AUTH` of the Worker `bi-components-router`: the Worker sends it in the header `X-Origin-Auth` of every request it forwards. Once the Worker sends it, Terraform writes the repository secret `ORIGIN_AUTH_SECRET` (the name of that secret, not its value); from then on the deploy workflows give it to the services as `ORIGIN_AUTH` (`--update-secrets`), and they refuse what does not come from the Worker: the example server (`docs/examples/server/origin_auth.py`, `/health` excepted) and the chat of the AI SDK (`docs/examples/ai-sdk/proxy.ts`) answer 403, and the Streamlit app runs only for sessions opened through the Worker. Cube does not check it: it serves the public sample orders, with the public token of its page. Without `ORIGIN_AUTH_SECRET`, nothing changes.

### If your organisation restricts public services

The service is deployed with `--allow-unauthenticated`. If the organisation policy "Domain restricted sharing" is enforced, that step is refused and an administrator has to allow public access for this project.

## `deploy-example-apps.yml`: the example applications on Cloud Run

Builds one image per application, from the root of the repository, and deploys it as its own Cloud Run service, on every push to `main` that touches these examples, the library (`src/`, which the chat bundles), the Python package (which the example server imports) or the example data. It can also be started by hand from the Actions tab, on `main`.

| Service | Image | Address on `unytics.io` |
|---|---|---|
| `bi-components-ai-sdk` | [`docs/examples/ai-sdk/Dockerfile`](../../docs/examples/ai-sdk/Dockerfile) | `/bi-components/examples/ai-sdk/live` |
| `bi-components-example-server` | [`docs/examples/server/Dockerfile`](../../docs/examples/server/Dockerfile) | `/bi-components/examples/playground/` (the playground) and `/bi-components/examples/mcp-app/mcp` (the MCP endpoint) |

Each address is under the page of its example, which stays on the static site: `examples/ai-sdk/` is the page, `examples/ai-sdk/live` the app.

- The chat is a Next.js server (`output: 'standalone'`, with `basePath` set at build time), with `dist/` of the repository built in the image. It runs in recorded mode: no `MODEL` and no key are deployed, and a recorded model answers the suggested questions (`lib/recorded.mjs` of the example).
- The example server is Python (FastAPI, FastMCP, uvicorn), with `dist/` built in the image by Node.js, which does not run in it. One app serves the playground (its page, prepared at build time, and its API) and the MCP server, which answers over streamable HTTP with read-only tools on fake sales and serves the files of the library its interface loads, under its own path. `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp` is the address of its MCP endpoint, `PLAYGROUND_PATH=bi-components/examples/playground` the path of the playground. It keeps the results of `query_data` and the saved dashboards in memory (`stores.py`): `--max-instances 1`, or a dashboard saved on one instance would be missing on the next. It also receives `CONTACT_URL`, `CONTACT_LABEL` and the optional secrets `DBT_SL_*` (see the setup above).

Both use `--min-instances 0` (no cost without visitors; the first request after a while waits for an instance to start); the chat `--max-instances 2`. The workflow then checks each service at its Cloud Run address (with retries, while a new revision starts), and runs [`tests/example_apps.live.mjs`](../../tests/example_apps.live.mjs) against `unytics.io` in Chromium, through the Worker deployed by unytics/terraform: a recorded question draws a dashboard whose queries are answered, the MCP server lists and calls its tools and serves its interface, and the playground serves its page and configuration and answers queries with the rights of a profile. The playground and the MCP endpoint are then purged from the Cloudflare cache.

It uses the same Google Cloud project, service accounts and secrets as `deploy-streamlit-and-cube.yml`: nothing more to set up. The images are pushed to the same Artifact Registry repository (`ai-sdk`, `server`). The test job `example-apps` of `tests.yml` builds the images of the two applications on every pull request and runs the same checks against them.

The FastAPI app of the Cube example ([`docs/examples/cube/Dockerfile.app`](../../docs/examples/cube/Dockerfile.app)) is no longer deployed: the page of the Cube example queries Cube from the browser, and describes the version through a backend. The job `cube` of `tests.yml` still builds its image and checks its two pages in Chromium, in front of a real Cube. Its former addresses, `/bi-components/examples/cube-backend/` and `/bi-components/examples/cube-backend/app/`, redirect to `/bi-components/examples/cube/`.
