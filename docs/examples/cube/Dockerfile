# The Cube server of the example as one image, for Cloud Run (or any container platform): the configuration, the
# data model and the orders inside it. It serves https://unytics.io/bi-components/examples/cube/ (deployed by
# .github/workflows/deploy-streamlit-and-cube.yml, behind the Cloudflare Worker).
#
# Build from the root of the repository, which holds the example data:
#
#   docker build -f docs/examples/cube/Dockerfile -t bi-components-cube .
#   docker run --rm -p 4000:4000 bi-components-cube                       # http://localhost:4000/cubejs-api/v1
#
# The same files as `npm start` in this folder (Cube 1.8.37 and its DuckDB driver, which the image carries).
FROM cubejs/cube:v1.8.37

# Cube runs in /cube/conf: cube.js and model/ there, and the model reads ../data/orders.csv from it
WORKDIR /cube/conf
COPY docs/examples/cube/cube.js cube.js
COPY docs/examples/cube/model/ model/
COPY docs/examples/data/orders.csv /cube/data/orders.csv

# Production mode (no playground), with its cache and queue in memory: no Cube Store, one instance answers on its
# own (the default of production mode is Cube Store). Cube reads PORT (Cloud Run sets it). CUBEJS_API_SECRET and CUBE_BASE_PATH
# are given at deploy time: the example's secret and /cubejs-api by default (cube.js).
ENV CUBEJS_DEV_MODE=false \
    CUBEJS_CACHE_AND_QUEUE_DRIVER=memory \
    CUBEJS_TELEMETRY=false
EXPOSE 4000
CMD ["cubejs-server"]
