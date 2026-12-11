#!/usr/bin/env bash
# Prints the Cloudflare token of the cache purge: the secret bi-components-purger-cloudflare-token of Secret Manager,
# a token that can only purge the cache of unytics.io, created and rotated by unytics/terraform.
#
#   GCP_ACCESS_TOKEN=... PROJECT_ID=... purge_token.sh
#
# GCP_ACCESS_TOKEN: an access token of bi-components-purger (google-github-actions/auth, token_format: access_token,
# with the secrets GCP_PURGER_WORKLOAD_IDENTITY_PROVIDER and GCP_PURGER_SERVICE_ACCOUNT). Prints nothing, with a
# warning, when the token cannot be read: the purge is then skipped, never the deploy. The caller masks the value
# (echo "::add-mask::..."): a workflow command printed here would be captured with the token.
set -uo pipefail
SECRET=bi-components-purger-cloudflare-token
if [ -z "${GCP_ACCESS_TOKEN:-}" ] || [ -z "${PROJECT_ID:-}" ]; then
  echo "::warning::Cloudflare cache not purged: no identity for the purge (secrets GCP_PURGER_*, GCP_PROJECT_ID, set by unytics/terraform)" >&2
  exit 0
fi
token=$(curl -fsS -H "Authorization: Bearer $GCP_ACCESS_TOKEN" \
  "https://secretmanager.googleapis.com/v1/projects/$PROJECT_ID/secrets/$SECRET/versions/latest:access" \
  | python3 -c 'import base64, json, sys; print(base64.b64decode(json.load(sys.stdin)["payload"]["data"]).decode())') \
  || { echo "::warning::Cloudflare cache not purged: the secret $SECRET could not be read" >&2; exit 0; }
printf '%s' "$token"
