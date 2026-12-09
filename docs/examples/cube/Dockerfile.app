# The FastAPI app of the example (app.py: dashboard.html, static.html and the tokens of GET /cube-token) as one image,
# for Cloud Run (or any container platform), in front of a Cube server (the Cube of Dockerfile, for example). The site
# does not run it: the job cube of .github/workflows/tests.yml builds it and checks its pages in a browser.
#
# Build from the root of the repository: app.py imports the package from python/src and serves src/.
#
#   docker build -f docs/examples/cube/Dockerfile.app -t bi-components-cube-backend .
#   docker run --rm -p 8080:8080 -e CUBE_URL=http://host.docker.internal:4000 bi-components-cube-backend
#
# CUBE_URL (the Cube server, from this app), CUBE_PUBLIC_URL (its REST API, from the browser), CUBEJS_API_SECRET and
# BASE_URL_PATH (the path the app is served under, empty by default) are given at deploy time.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080
RUN pip install --no-cache-dir "fastapi>=0.115" "uvicorn>=0.30" "opentelemetry-api<1.46"
WORKDIR /app
# The same layout as the repository: app.py finds python/src, schema/ and src/ from its folder
COPY python/src/ python/src/
COPY schema/ schema/
COPY src/ src/
COPY docs/examples/cube/app.py docs/examples/cube/dashboard.html docs/examples/cube/static.html docs/examples/cube/
USER nobody
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app:app --app-dir docs/examples/cube --host 0.0.0.0 --port $PORT"]
