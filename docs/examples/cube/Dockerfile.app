# The FastAPI app of the example (app.py: dashboard.html, static.html and the tokens of GET /cube-token) as one image,
# for Cloud Run (or any container platform). It serves https://unytics.io/bi-components/examples/cube-backend/app/
# (deployed by .github/workflows/deploy-example-apps.yml, behind the Cloudflare Worker), in front of the Cube of
# Dockerfile, which the workflow deploy-playground.yml deploys.
#
# Build from the root of the repository: app.py imports the package from python/src and serves src/.
#
#   docker build -f docs/examples/cube/Dockerfile.app -t bi-components-cube-backend .
#   docker run --rm -p 8080:8080 -e BASE_URL_PATH= -e CUBE_URL=http://host.docker.internal:4000 bi-components-cube-backend
#
# CUBE_URL (the Cube server, from this app), CUBE_PUBLIC_URL (its REST API, from the browser) and CUBEJS_API_SECRET
# are given at deploy time.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    BASE_URL_PATH=bi-components/examples/cube-backend/app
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
