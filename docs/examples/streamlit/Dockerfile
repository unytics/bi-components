# The Streamlit example as one image, for Cloud Run (or any container platform). It serves
# https://unytics.io/bi-components/examples/streamlit/ (deployed by .github/workflows/deploy-streamlit-and-cube.yml).
#
# Build from the root of the repository, which holds the example data, and the tools, the loop of the model and the
# engine it shares with the example server (docs/examples/server: tools.py, agent.py, engines/duckdb.py, demo_data.py):
#
#   docker build -f docs/examples/streamlit/Dockerfile -t bi-components-streamlit .
#   docker run --rm -p 8080:8080 -e BASE_URL_PATH= bi-components-streamlit       # http://localhost:8080

# dist/: the Python package carries its manifest and the reference of the tags (python/setup.py). Node.js builds it;
# the image has none. The frames load the library from https://unytics.io/bi-components/dist/ (app.py), not from here.
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ scripts/
COPY src/ src/
COPY packages/ packages/
RUN npm run build

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    # Path the app is served under, and the only site allowed to open its WebSocket
    BASE_URL_PATH=bi-components/examples/streamlit \
    ALLOWED_ORIGIN=https://unytics.io
WORKDIR /app
COPY package.json package.json
COPY --from=build /repo/dist/ dist/
COPY schema/ schema/
COPY python/ python/
COPY docs/examples/streamlit/requirements.txt docs/examples/streamlit/
RUN pip install --no-cache-dir -r docs/examples/streamlit/requirements.txt
# Same layout as the repository: the code reads the example data relative to itself
COPY docs/examples/examples.css docs/examples/examples.css
COPY docs/examples/data/orders.csv docs/examples/data/orders.csv
# The modules of the example server the app imports (its tools, the loop of the model, the engine, the data), not its app
COPY docs/examples/server/*.py docs/examples/server/system_prompt.md docs/examples/server/
COPY docs/examples/server/engines/ docs/examples/server/engines/
COPY docs/examples/streamlit/ docs/examples/streamlit/
RUN useradd --create-home app && chown -R app /app
USER app
# Started from the folder of the example: Streamlit reads its .streamlit/config.toml there (the colours of the playground)
WORKDIR /app/docs/examples/streamlit
EXPOSE 8080
# Production settings: no file watching, no developer menu, and no Python traceback shown to visitors
CMD ["sh", "-c", "exec streamlit run app.py --server.port=\"$PORT\" --server.address=0.0.0.0 --server.headless=true --server.fileWatcherType=none --server.runOnSave=false --browser.gatherUsageStats=false --client.showErrorDetails=none --client.toolbarMode=minimal --server.baseUrlPath=\"$BASE_URL_PATH\" --server.corsAllowedOrigins=\"$ALLOWED_ORIGIN\""]
