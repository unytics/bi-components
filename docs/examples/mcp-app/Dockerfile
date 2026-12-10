# The MCP server of the example as one image, for Cloud Run (or any container platform): a remote MCP server over
# streamable HTTP, on fake sales (their dates moved to end yesterday). It serves https://unytics.io/bi-components/examples/mcp-app/mcp
# (deployed by .github/workflows/deploy-example-apps.yml, behind the Cloudflare Worker).
#
# Build from the root of the repository: Node.js builds dist/ (the files the interface loads), then the image runs
# Python only: the package of the repository, FastMCP and DuckDB.
#
#   docker build -f docs/examples/mcp-app/Dockerfile -t bi-components-mcp-app .
#   docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp bi-components-mcp-app     # http://localhost:8080/mcp
#
# PUBLIC_URL is the public address of the MCP endpoint: the endpoint is served at its path, and the interface loads
# PUBLIC_URL/static/bi-components-host.js (the client lets it load from that origin only).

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
    STATIC_DIR=/app/dist \
    FONTS_DIR=/app/fonts \
    DATA_DIR=/app/docs/examples/data
WORKDIR /app
# The package of the repository carries dist/ and the schemas (python/setup.py reads them from the repository)
COPY package.json ./
COPY schema/ schema/
COPY python/ python/
COPY --from=build /repo/dist/ dist/
COPY --from=build /repo/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2 /repo/node_modules/@fontsource-variable/inter/LICENSE fonts/
COPY docs/examples/mcp-app/requirements.txt docs/examples/mcp-app/
RUN pip install --no-cache-dir -r docs/examples/mcp-app/requirements.txt
COPY docs/examples/data/sales.csv docs/examples/data/sales_measures.json docs/examples/data/
COPY docs/examples/mcp-app/server.py docs/examples/mcp-app/artifact.js docs/examples/mcp-app/
USER nobody
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn server:app --app-dir docs/examples/mcp-app --host 0.0.0.0 --port \"$PORT\" --no-server-header"]
