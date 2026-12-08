# The chat of the CopilotKit example as one image, for Cloud Run (or any container platform). It serves
# https://unytics.io/bi-components/examples/copilotkit/live/ (deployed by .github/workflows/deploy-example-apps.yml, behind the
# Cloudflare Worker). No key is in the image: without MODEL, the recorded answers of lib/recorded.mjs reply.
#
# Build from the root of the repository: the app imports src/ and dist/ of the repository, and reads the example data.
#
#   docker build -f docs/examples/copilotkit/Dockerfile -t bi-components-copilotkit .
#   docker run --rm -p 8080:8080 bi-components-copilotkit        # http://localhost:8080/bi-components/examples/copilotkit/live
#
# BASE_PATH is the path the app is served under, fixed at build time (basePath of next.config.mjs):
# --build-arg BASE_PATH= serves it at the root.

# dist/ of the repository: the frames load bi-components.js, layout.css, echarts.js and ssf.js from it
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ scripts/
COPY packages/ packages/
COPY src/ src/
RUN npm run build

# The app, built as a server of its own (output: 'standalone')
COPY docs/examples/copilotkit/package.json docs/examples/copilotkit/
RUN cd docs/examples/copilotkit && npm install --no-audit --no-fund
COPY docs/examples/data/ docs/examples/data/
COPY docs/examples/copilotkit/ docs/examples/copilotkit/
ARG BASE_PATH=/bi-components/examples/copilotkit/live
ENV NEXT_TELEMETRY_DISABLED=1
RUN cd docs/examples/copilotkit && BASE_PATH="$BASE_PATH" npx next build

FROM node:22-slim
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    COPILOTKIT_TELEMETRY_DISABLED=true \
    PORT=8080 \
    HOSTNAME=0.0.0.0
WORKDIR /app
# The same layout as the repository: the server reads ../../../dist and ../data/orders.csv from its folder
COPY --from=build /repo/docs/examples/copilotkit/.next/standalone/ ./
COPY --from=build /repo/docs/examples/copilotkit/.next/static/ docs/examples/copilotkit/.next/static/
COPY --from=build /repo/dist/ dist/
COPY --from=build /repo/docs/examples/data/orders.csv docs/examples/data/orders.csv
# DuckDB loads its native library itself, which the trace of Next does not see: the whole package
COPY --from=build /repo/docs/examples/copilotkit/node_modules/@duckdb/ docs/examples/copilotkit/node_modules/@duckdb/
WORKDIR /app/docs/examples/copilotkit
USER node
EXPOSE 8080
CMD ["node", "server.js"]
