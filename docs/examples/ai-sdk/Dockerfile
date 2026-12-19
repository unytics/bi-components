# The chat of the AI SDK example as one image, for Cloud Run (or any container platform). It serves
# https://unytics.io/bi-components/examples/ai-sdk/live/ (deployed by .github/workflows/deploy-example-apps.yml, behind the
# Cloudflare Worker). No key is in the image: without MODEL, the recorded answers of lib/recorded.mjs reply.
#
# Build from the root of the repository: the app imports src/ and dist/ of the repository, and reads the example data.
#
#   docker build -f docs/examples/ai-sdk/Dockerfile -t bi-components-ai-sdk .
#   docker run --rm -p 8080:8080 bi-components-ai-sdk        # http://localhost:8080/bi-components/examples/ai-sdk/live
#
# BASE_PATH is the path the app is served under, fixed at build time (basePath of next.config.mjs):
# --build-arg BASE_PATH= serves it at the root.

# dist/ of the repository: the frames load bi-components.js, layout.css, inter.woff2, echarts.js and ssf.js from it
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ scripts/
COPY bin/ bin/
COPY packages/ packages/
COPY src/ src/
RUN npm run build

# The app, built as a server of its own (output: 'standalone')
COPY docs/examples/ai-sdk/package.json docs/examples/ai-sdk/
RUN cd docs/examples/ai-sdk && npm install --no-audit --no-fund
COPY docs/examples/data/ docs/examples/data/
COPY docs/examples/ai-sdk/ docs/examples/ai-sdk/
ARG BASE_PATH=/bi-components/examples/ai-sdk/live
ENV NEXT_TELEMETRY_DISABLED=1
RUN cd docs/examples/ai-sdk && BASE_PATH="$BASE_PATH" npx next build

FROM node:22-slim
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8080 \
    HOSTNAME=0.0.0.0
WORKDIR /app
# The same layout as the repository: the server reads ../../../dist and ../data/orders.csv from its folder
COPY --from=build /repo/docs/examples/ai-sdk/.next/standalone/ ./
COPY --from=build /repo/docs/examples/ai-sdk/.next/static/ docs/examples/ai-sdk/.next/static/
COPY --from=build /repo/dist/ dist/
COPY --from=build /repo/docs/examples/data/orders.csv docs/examples/data/orders.csv
# DuckDB loads its native library itself, which the trace of Next does not see: the whole package
COPY --from=build /repo/docs/examples/ai-sdk/node_modules/@duckdb/ docs/examples/ai-sdk/node_modules/@duckdb/
WORKDIR /app/docs/examples/ai-sdk
USER node
EXPOSE 8080
CMD ["node", "server.js"]
