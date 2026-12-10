# The example server as one image, for Cloud Run (or any container platform): the MCP endpoint, the page of the
# saved artifacts, the playground page and their API, in one process. Online at
#   https://unytics.io/bi-components/examples/mcp-app/mcp        the MCP endpoint
#   https://unytics.io/bi-components/examples/playground/        the playground
# (deployed by .github/workflows/deploy-example-apps.yml, behind the Cloudflare Worker).
#
# Build from the root of the repository: Node.js builds dist/ (the files the interface of the MCP App loads), then the
# image runs Python only.
#
#   docker build -f docs/examples/server/Dockerfile -t bi-components-server .
#   docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp -e PLAYGROUND_PATH= bi-components-server
#   # http://localhost:8080/ (the playground), http://localhost:8080/mcp

# dist/ of the repository: bi-components-host.js, and the bi-components.js, layout.css, echarts.js its frames load;
# and Inter (SIL Open Font License), from the npm package @fontsource-variable/inter, with its license
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ scripts/
COPY packages/ packages/
COPY src/ src/
RUN npm run build

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp \
    PLAYGROUND_PATH=bi-components/examples/playground \
    STATIC_DIR=/app/dist \
    FONTS_DIR=/app/fonts \
    # Where the "set this up at my company" button of the playground leads (empty: the issues of the repository)
    CONTACT_URL="" \
    CONTACT_LABEL="Get in touch"
WORKDIR /app
# The package of the repository carries dist/ and the schemas (python/setup.py reads them from the repository)
COPY package.json ./
COPY schema/ schema/
COPY python/ python/
COPY --from=build /repo/dist/ dist/
COPY --from=build /repo/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2 /repo/node_modules/@fontsource-variable/inter/LICENSE fonts/
COPY docs/examples/server/requirements.txt docs/examples/server/
RUN pip install --no-cache-dir -r docs/examples/server/requirements.txt
# Same layout as the repository: the code reads the example data relative to itself. The semantic manifest is what
# `dbt parse` wrote for the dbt project of the examples: MetricFlow reads it, no dbt in the image
COPY docs/examples/data/sales.csv docs/examples/data/sales_measures.json docs/examples/data/orders.csv docs/examples/data/
COPY docs/examples/metricflow/semantic_manifest.json docs/examples/metricflow/semantic_manifest.json
COPY docs/assets/bi_components_logo.svg docs/assets/bi_components_logo.svg
COPY docs/examples/server/ docs/examples/server/
# The interface of the playground is prepared here, not at start-up: its two fonts are downloaded into the image
# (the disk of a container does not survive a restart)
RUN cd docs/examples/server && python -c "import playground; print(len(playground.build_interface_js()), 'bytes of interface code')"
USER nobody
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn server:app --app-dir docs/examples/server --host 0.0.0.0 --port \"$PORT\" --no-server-header"]
