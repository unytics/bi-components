#!/usr/bin/env bash
# Deploys the Worker of unytics.io (worker.js) with the address of each Cloud Run service it forwards to.
#
#   PROJECT_ID=... REGION=... CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... deploy.sh [service that must exist...]
#
# Run by deploy-playground.yml and deploy-example-apps.yml, each after its own services, which it names: they must
# exist. Both pass the address of every service, because `wrangler deploy` keeps only the variables it is given.
# Another service that does not exist yet is left out, with a warning: its path answers 503 until it is deployed.
set -euo pipefail
cd "$(dirname "$0")"

# Variable of worker.js = Cloud Run service
SERVICES=(
  PLAYGROUND_ORIGIN=bi-components-playground
  PLAYGROUND_STREAMLIT_ORIGIN=bi-components-streamlit
  STREAMLIT_BASIC_ORIGIN=bi-components-streamlit-example
  CUBE_ORIGIN=bi-components-cube
  AI_SDK_ORIGIN=bi-components-ai-sdk
  COPILOTKIT_ORIGIN=bi-components-copilotkit
  MCP_APP_ORIGIN=bi-components-mcp-app
  CUBE_BACKEND_ORIGIN=bi-components-cube-backend
)

# One call for every service: if it fails, nothing is deployed (a missing address would cut a path that works)
listed=$(gcloud run services list --project "$PROJECT_ID" --region "$REGION" --format 'value(metadata.name,status.url)')
for required in "$@"; do
  awk -v s="$required" '$1 == s { found = 1 } END { exit !found }' <<< "$listed" || { echo "No Cloud Run service $required"; exit 1; }
done
vars=()
for pair in "${SERVICES[@]}"; do
  variable=${pair%%=*}
  service=${pair#*=}
  url=$(awk -v s="$service" '$1 == s { print $2 }' <<< "$listed")
  if [ -n "$url" ]; then
    vars+=(--var "$variable:$url")
  else
    echo "::warning::No Cloud Run service $service yet: $variable is not set, its path answers 503"
  fi
done
npx --yes wrangler@4 deploy "${vars[@]}"
