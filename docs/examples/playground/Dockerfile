# One image for the Python examples, for Cloud Run (or any container platform). SERVER chooses what runs:
#
#   fastapi (default)   the playground, served by FastAPI     docs/examples/playground/servers/fastapi
#   streamlit           the playground, served by Streamlit   docs/examples/playground/servers/streamlit (not online)
#   streamlit-basic     a dashboard among Streamlit widgets   docs/examples/streamlit-basic
#
# Build from the root of the repository, which holds the example data:
#
#   docker build -f docs/examples/playground/Dockerfile -t bi-components-playground .
#   docker run --rm -p 8080:8080 -e BASE_URL_PATH= bi-components-playground                      # http://localhost:8080
#   docker run --rm -p 8080:8080 -e BASE_URL_PATH= -e SERVER=streamlit bi-components-playground

# dist/ (bi-components.js, bi-components-host.js, echarts.js, ssf.js, and the manifest of the tags its validator reads):
# the Python package carries them (python/setup.py). Node.js builds them; the image itself has none.
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts/ scripts/
COPY src/ src/
# The build also writes the A2UI catalog and the types of the React and Vue components
COPY packages/ packages/
RUN npm run build

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    SERVER=fastapi \
    # Path the app is served under, and (Streamlit) the only site allowed to open its WebSocket:
    # the playground is published at https://unytics.io/bi-components/examples/playground/
    BASE_URL_PATH=bi-components/examples/playground \
    ALLOWED_ORIGIN=https://unytics.io \
    # Where the "set this up at my company" button leads (empty: the issues of the repository)
    CONTACT_URL="" \
    CONTACT_LABEL="Get in touch"

WORKDIR /app

# The Python package of BI Components is installed from the repository (./python in the requirements):
# its build reads the version in package.json and copies dist/ and the schemas of the contract
COPY package.json package.json
COPY --from=build /repo/dist/ dist/
COPY schema/ schema/
COPY python/ python/

# An application needs only one of the two servers; the image carries both, and httpx for the tests.
# MetricFlow and the client of the dbt Semantic Layer (the extras of the package) are the other engines a visitor
# can choose; without them, the playground offers the file of measures alone. The dbt Semantic Layer also needs
# DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID at run time (never in the image).
COPY docs/examples/playground/servers/fastapi/requirements.txt requirements-fastapi.txt
COPY docs/examples/playground/servers/streamlit/requirements.txt requirements-streamlit.txt
RUN pip install --no-cache-dir -r requirements-fastapi.txt -r requirements-streamlit.txt "./python[metricflow,dbt]" httpx

# Same layout as the repository: the code reads the example data relative to itself
COPY docs/examples/examples.css docs/examples/examples.css
COPY docs/examples/data/orders.csv docs/examples/data/orders.csv
# What `dbt parse` wrote for the dbt project of the examples: MetricFlow reads it, no dbt in the image
COPY docs/examples/metricflow/semantic_manifest.json docs/examples/metricflow/semantic_manifest.json
COPY docs/assets/bi_components_logo.svg docs/assets/bi_components_logo.svg
COPY docs/examples/playground/ docs/examples/playground/
COPY docs/examples/streamlit-basic/ docs/examples/streamlit-basic/

# The interface is prepared here, not at start-up: the fonts are downloaded into the image (the disk of a
# container does not survive a restart), then the tests run against the result. The pages import
# bi-components-host.js from its address (BI_COMPONENTS_URL), their frames load bi-components.js, and they link the
# conversation.css next to it: the server reads no file of dist/ for the interface (the Python package carries dist/
# for its validator, which reads the manifest of the tags).
RUN cd docs/examples/playground \
    && python -c "from core import playground; print(len(playground.interface_js()), 'bytes of interface code')" \
    && python -m unittest test_playground.py

RUN useradd --create-home app && chown -R app /app
USER app
EXPOSE 8080

CMD ["sh", "docs/examples/playground/start.sh"]
