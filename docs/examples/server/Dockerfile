# The example server as one image, for Cloud Run (or any container platform): the MCP endpoint, the page of the
# saved artifacts, the playground page and their API, in one process. Online at
#   https://unytics.io/bi-components/examples/mcp-app/mcp        the MCP endpoint
#   https://unytics.io/bi-components/examples/playground/        the playground
# (deployed by .github/workflows/deploy-example-apps.yml, behind the Cloudflare Worker).
#
# Build from the root of the repository: Node.js builds dist/ (the files the interface of the MCP App loads) and the
# renderer of the outputs, then the image runs Python only.
#
#   docker build -f docs/examples/server/Dockerfile -t bi-components-server .
#   docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp -e PLAYGROUND_PATH= bi-components-server
#   # http://localhost:8080/ (the playground), http://localhost:8080/mcp

# dist/ of the repository, which the Python package copies when it is installed below (python/setup.py): the server
# serves the package's copy (bi_components.static_dir()), bi-components-host.js, bi-components-chat.js, chat.css, and the
# bi-components.js, layout.css, echarts.js and inter.woff2 (Inter, SIL Open Font License) its frames load
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ scripts/
COPY bin/ bin/
COPY packages/ packages/
COPY src/ src/
RUN npm run build
# The renderer of the outputs, as the platform wheel of the package carries it (scripts/build_renderer.mjs --sea):
# this Node with the bundle inside, one executable. The schedules and "Send now" of the playground render the
# dashboards on the server with it (Artifact.render, in sending.py); no Node in the image below.
COPY bin/ bin/
RUN node scripts/build_renderer.mjs --sea

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp \
    PLAYGROUND_PATH=bi-components/examples/playground \
    # Where the "set this up at my company" button of the playground leads (empty: the issues of the repository)
    CONTACT_URL="" \
    CONTACT_LABEL="Get in touch"
WORKDIR /app
# The package of the repository carries dist/ and the schemas (python/setup.py reads them from the repository):
# dist/ is there before the package is installed
COPY package.json ./
COPY schema/ schema/
COPY python/ python/
COPY --from=build /repo/dist/ dist/
# The modules the playground imports to ask Cube itself (src/connectors/cube.js), served under its page
COPY src/ src/
COPY docs/examples/server/requirements.txt docs/examples/server/
# BIC_RENDERER=bin: the package carries the renderer built above, as a platform wheel does (python/setup.py). Mounted
# for this step only. Building the package leaves two more copies of it (130 MB each) in python/: the one setup.py
# puts in src/bi_components/_bin and the one of setuptools in build/. Removed in the same step, so no layer keeps them:
# the executable is in the image once, in site-packages
RUN --mount=type=bind,from=build,source=/repo/build/renderer,target=/app/build/renderer \
    BIC_RENDERER=bin pip install --no-cache-dir -r docs/examples/server/requirements.txt \
    && rm -rf python/build python/src/bi_components/_bin python/src/*.egg-info python/*.egg-info
# Same layout as the repository: the code reads the example data relative to itself. The semantic manifest is what
# `dbt parse` wrote for the dbt project of the examples: MetricFlow reads it, no dbt in the image
COPY docs/examples/data/orders.csv docs/examples/data/
COPY docs/examples/metricflow/semantic_manifest.json docs/examples/metricflow/semantic_manifest.json
COPY docs/assets/bi_components_logo.svg docs/assets/bi_components_logo.svg
COPY docs/examples/server/ docs/examples/server/
# The interface of the playground is prepared here, not at start-up; so are the indexes of the recorded conversations
# and artifacts, which a new instance copies instead of reading every file (stores.py), and the bytecode of the server
# (PYTHONDONTWRITEBYTECODE: an instance would compile it again at each start)
RUN cd docs/examples/server && python -c "import playground; print(len(playground.build_interface_js()), 'bytes of interface code')" \
    && python -c "import stores; stores.rebuild_seed_indexes()" && chmod a+r data/*/.index.json \
    && python -m compileall -q -x '/tests/' .
# The renderer answers, without Node
RUN python -c "from bi_components.outputs._api import _renderer_command; import subprocess; print(subprocess.run([*_renderer_command(), '--version'], check=True, capture_output=True, text=True).stdout.strip(), 'renders')"
USER nobody
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn server:app --app-dir docs/examples/server --host 0.0.0.0 --port \"$PORT\" --no-server-header"]
