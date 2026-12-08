# The MCP server of the example as one image, for Cloud Run (or any container platform): a remote MCP server over
# streamable HTTP, read-only, on the public sample orders. It serves https://unytics.io/bi-components/examples/mcp-app/mcp
# (deployed by .github/workflows/deploy-example-apps.yml, behind the Cloudflare Worker).
#
# Build from the root of the repository: the server imports the checks of src/ and reads the example data.
#
#   docker build -f docs/examples/mcp-app/Dockerfile -t bi-components-mcp-app .
#   docker run --rm -p 8080:8080 -e MCP_PATH=/mcp bi-components-mcp-app        # http://localhost:8080/mcp
FROM node:22-slim
ENV NODE_ENV=production \
    PORT=8080 \
    MCP_PATH=/bi-components/examples/mcp-app/mcp
WORKDIR /app
COPY docs/examples/mcp-app/package.json docs/examples/mcp-app/
RUN cd docs/examples/mcp-app && npm install --omit=dev --no-audit --no-fund
# The same layout as the repository: ../../../src and ../data/orders.csv from the folder of the server
COPY src/ src/
COPY docs/examples/data/orders.csv docs/examples/data/orders.csv
COPY docs/examples/mcp-app/ docs/examples/mcp-app/
WORKDIR /app/docs/examples/mcp-app
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
