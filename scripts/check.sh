#!/usr/bin/env bash
# Every local check of the repository, from any checkout or git worktree, the way .github/workflows/tests.yml runs them.
# Each step runs even when one before failed; a table at the end says which passed, in how many seconds, and the
# exit code is not zero when one failed. The output of each step is in .check/logs/<step>.log (gitignored); the end of
# the log of a failed step is printed.
#
#   scripts/check.sh                    the fast set: build, npm test, the Python tests, the example server, the docs
#   scripts/check.sh --all              and the browser tests, the apps, Streamlit, Open WebUI, Python without fastmcp
#   scripts/check.sh --only python      only one group (js, python, docs, e2e; several: --only js,docs)
#   scripts/check.sh --e2e              the fast set and the browser tests (ONLY="data table" scripts/check.sh --only e2e)
#   scripts/check.sh --no-fastmcp       the fast set and the Python tests in a venv without fastmcp (as the CI on 3.10)
#   scripts/check.sh --serial           the tests one after the other (by default those of the fast set run at once)
#   scripts/check.sh -v                 the output of each step as it runs, not only in its log (implies --serial)
#
# Before every step: node_modules (npm ci when missing or older than package-lock.json; offline, a link to the
# node_modules of the main checkout), npm run build, and the copies of dist/ and schema/ the Python package carries
# (python/setup.py copy). The Python steps use this checkout's package (PYTHONPATH=python/src) with the python3 of
# the PATH, which needs the requirements of the CI: pip install -r docs/examples/server/requirements.txt
# -r docs/examples/streamlit/requirements.txt httpx jsonschema pytest, and mkdocs-material mkdocs-redirects.
#
# Not reproduced here (CI jobs): Firefox and WebKit (BROWSER=firefox node tests/e2e/run.mjs by hand), the shards, the
# React/Vue/Svelte/Docusaurus apps (npm run build:apps, see CONTRIBUTING.md), Cube, MetricFlow, the dbt Semantic Layer
# (a secret), Supabase, the Docker images of example-apps, the wheels, the evals, the screenshots and the phone checks.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
CHECK="$ROOT/.check"
LOGS="$CHECK/logs"
PYTHON="${PYTHON:-python3}"
export PYTHONPATH="$ROOT/python/src${PYTHONPATH:+:$PYTHONPATH}"

groups="js,python,docs"
all=0 e2e=0 nofastmcp=0 verbose=0 serial=0
while [ $# -gt 0 ]; do
  case "$1" in
    --all) all=1; e2e=1; nofastmcp=1; groups="js,python,docs,e2e" ;;
    --e2e) e2e=1; groups="$groups,e2e" ;;
    --no-fastmcp) nofastmcp=1 ;;
    --only) shift; groups="${1:?--only takes js, python, docs or e2e}"
            case ",$groups," in *,e2e,*) e2e=1 ;; esac ;;
    --only=*) groups="${1#--only=}"; case ",$groups," in *,e2e,*) e2e=1 ;; esac ;;
    --serial) serial=1 ;;
    -v|--verbose) verbose=1 ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option $1 (scripts/check.sh --help)" >&2; exit 2 ;;
  esac
  shift
done
for group in ${groups//,/ }; do
  case "$group" in js|python|docs|e2e) ;; *) echo "Unknown group $group: js, python, docs or e2e" >&2; exit 2 ;; esac
done
wants() { case ",$groups," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }

rm -rf "$LOGS" && mkdir -p "$LOGS"
names=() pending=()

# step <name> <function>: runs it, its output in .check/logs/<name>.log, "<status> <seconds>" in <name>.result
step() {
  local name="$1" start status; start=$(date +%s.%N)
  if [ "$verbose" = 1 ]; then
    ( "$2" ) 2>&1 | tee "$LOGS/$name.log"; status=${PIPESTATUS[0]}
  else
    ( "$2" ) > "$LOGS/$name.log" 2>&1; status=$?
  fi
  echo "$status $(awk "BEGIN { printf \"%.1f\", $(date +%s.%N) - $start }")" > "$LOGS/$name.result"
}

# report <name>: its line, and the end of its log when it failed
report() {
  local name="$1" status seconds; read -r status seconds < "$LOGS/$name.result"
  names+=("$name")
  if [ "$status" = 0 ]; then
    printf '%-22s pass  %ss\n' "$name" "$seconds"
  else
    printf '%-22s FAIL  %ss  (%s)\n' "$name" "$seconds" "$LOGS/$name.log"
    [ "$verbose" = 1 ] || tail -n 30 "$LOGS/$name.log" | sed 's/^/    /'
  fi
}

# run <name> <function>: one step now
run() { [ "$verbose" = 1 ] && echo "== $1"; step "$1" "$2"; report "$1"; }

# queue <name> <function>, then flush: the steps queued, all at once (one at a time with --serial or -v)
queue() { pending+=("$1" "$2"); }
flush() {
  local i pids=()
  [ ${#pending[@]} -gt 0 ] || return 0
  if [ "$serial" = 1 ] || [ "$verbose" = 1 ]; then
    for ((i = 0; i < ${#pending[@]}; i += 2)); do run "${pending[$i]}" "${pending[$((i + 1))]}"; done
  else
    for ((i = 0; i < ${#pending[@]}; i += 2)); do step "${pending[$i]}" "${pending[$((i + 1))]}" & pids+=($!); done
    wait "${pids[@]}"
    for ((i = 0; i < ${#pending[@]}; i += 2)); do report "${pending[$i]}"; done
  fi
  pending=()
}

# --- the steps ---

node_modules() {
  if [ -d node_modules ] && [ ! node_modules/.package-lock.json -ot package-lock.json ]; then
    echo "node_modules is up to date"; return 0
  fi
  if npm ci --no-audit --no-fund; then return 0; fi
  # Offline: the node_modules of the main checkout, when this is a worktree of it
  local main; main="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"
  if [ "$main" != "$ROOT" ] && [ -d "$main/node_modules" ]; then
    echo "npm ci failed: using $main/node_modules"; rm -rf node_modules; ln -s "$main/node_modules" node_modules; return 0
  fi
  return 1
}

build() { npm run build; }
npm_test() { npm test; }
copy_python_assets() { "$PYTHON" python/setup.py copy && echo "dist/ and schema/ copied into python/src/bi_components"; }

python_tests() { "$PYTHON" -m pytest -q python/tests; }
# Separately from python/tests: together, their conftest files conflict
server_tests() { "$PYTHON" -m pytest -q docs/examples/server; }
streamlit_tests() { "$PYTHON" -m pytest -q docs/examples/streamlit; }
open_webui_tests() { "$PYTHON" -m unittest docs/examples/open-webui/test_open_webui.py; }

# The CI on Python 3.10 has the package with its extras, not the requirements of the server: fastmcp is missing, and
# every test must import without it. A venv of .check/, made again when python/pyproject.toml changes; the package
# itself is this checkout's (PYTHONPATH), not the one installed in the venv
no_fastmcp_tests() {
  local venv="$CHECK/venv-no-fastmcp" key; key="$(cksum < python/pyproject.toml)"
  if [ ! -x "$venv/bin/python" ] || [ "$(cat "$venv/.key" 2>/dev/null)" != "$key" ]; then
    rm -rf "$venv"
    if command -v uv > /dev/null; then
      uv venv -q --python 3.10 "$venv" 2> /dev/null || uv venv -q "$venv" || return 1
      VIRTUAL_ENV="$venv" uv pip install -q "./python[duckdb,yaml,sqlglot]" httpx jsonschema || return 1
      VIRTUAL_ENV="$venv" uv pip uninstall -q bi-components || return 1
    else
      "$PYTHON" -m venv "$venv" && "$venv/bin/pip" install -q "./python[duckdb,yaml,sqlglot]" httpx jsonschema \
        && "$venv/bin/pip" uninstall -q -y bi-components || return 1
    fi
    echo "$key" > "$venv/.key"
  fi
  "$venv/bin/python" --version
  if "$venv/bin/python" -c "import fastmcp" 2> /dev/null; then echo "fastmcp is in $venv: remove it"; return 1; fi
  (cd python && "$venv/bin/python" -m unittest discover tests)
}

doc_budget() { "$PYTHON" scripts/doc_budget.py --strict; }
mkdocs_build() { "$PYTHON" -m mkdocs build --strict --site-dir "$CHECK/site"; }

# Playwright: the one of node_modules or of the machine (tests/e2e/harness.mjs), else the version of the CI, installed
# without saving it, with Chromium
playwright() {
  node --input-type=module -e "import { loadPlaywright } from './tests/e2e/harness.mjs'; process.exit((await loadPlaywright()) ? 0 : 1)" && return 0
  local version; version="$(grep -o 'playwright@[0-9.]*' .github/workflows/tests.yml | head -1)"
  npm install --no-save --no-audit --no-fund "${version:-playwright}" && npx playwright install chromium
}

# In E2E_SHARDS parts at once (3 by default, as the CI; 1 with ONLY), each in its log, printed after. A part that
# fails is run again alone: it fails only if it fails then too, and a warning names the checks that failed first
browser_tests() {
  playwright && npm run build:examples || return 1
  local shards="${E2E_SHARDS:-3}" pids=() status=0 i
  [ -n "${ONLY:-}" ] && shards=1
  for i in $(seq 1 "$shards"); do
    SHARD="$i/$shards" CI=1 node tests/e2e/run.mjs > "$LOGS/browser-e2e-$i.log" 2>&1 &
    pids+=($!)
  done
  for i in "${!pids[@]}"; do
    wait "${pids[$i]}" && continue
    # A check that times its steps can fail under the load of the other parts: its part again, alone, once
    local part=$((i + 1))
    mv "$LOGS/browser-e2e-$part.log" "$LOGS/browser-e2e-$part-first.log"
    if SHARD="$part/$shards" CI=1 node tests/e2e/run.mjs > "$LOGS/browser-e2e-$part.log" 2>&1; then
      echo "browser-e2e: part $part/$shards failed beside the others, passed alone ($(grep -h '^✖' "$LOGS/browser-e2e-$part-first.log" | cut -c1-90 | paste -sd ';'))" >> "$LOGS/warnings"
    else
      status=1
    fi
  done
  for i in $(seq 1 "$shards"); do echo "== part $i/$shards"; cat "$LOGS/browser-e2e-$i.log"; done
  return "$status"
}

# The example server on a free port, for the FastAPI sandbox (as the job apps; its React/Vue/Svelte apps need
# npm run build:apps, which this script does not run)
apps_tests() {
  playwright || return 1
  local port; port="$("$PYTHON" -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
  "$PYTHON" -m uvicorn server:app --app-dir docs/examples/server --port "$port" > "$LOGS/apps-server.log" 2>&1 &
  local server=$! status=1
  for _ in $(seq 1 60); do
    if curl -sf "http://127.0.0.1:$port/health" > /dev/null; then status=0; break; fi
    kill -0 "$server" 2> /dev/null || break
    sleep 0.5
  done
  if [ "$status" = 0 ]; then
    API_URL="http://127.0.0.1:$port" APPS="${APPS:-fastapi-sandbox}" CI=1 node tests/apps.e2e.mjs; status=$?
  else
    echo "The example server did not start:"; cat "$LOGS/apps-server.log"
  fi
  kill "$server" 2> /dev/null; wait "$server" 2> /dev/null
  return "$status"
}

echo "scripts/check.sh in $ROOT ($groups$([ "$nofastmcp" = 1 ] && echo ', no-fastmcp'))"
total_start=$(date +%s.%N)
run node_modules node_modules
run build build
if wants python || [ "$nofastmcp" = 1 ]; then run copy-python-assets copy_python_assets; fi
# The tests, at once: none of them writes what another reads
wants js && queue npm-test npm_test
if wants python; then
  queue python-tests python_tests
  queue server-tests server_tests
  if [ "$all" = 1 ]; then
    queue streamlit-tests streamlit_tests
    queue open-webui-tests open_webui_tests
  fi
fi
[ "$nofastmcp" = 1 ] && queue python-no-fastmcp no_fastmcp_tests
if wants docs; then
  queue doc-budget doc_budget
  queue mkdocs mkdocs_build
fi
flush
# The browsers after them: the browser tests run in parts at once already
if [ "$e2e" = 1 ] && wants e2e; then
  run browser-e2e browser_tests
  run apps-e2e apps_tests
fi
total=$(awk "BEGIN { printf \"%.1f\", $(date +%s.%N) - $total_start }")

failed=0
echo
printf '| %-20s | %-6s | %8s |\n' step result seconds
printf '|%s|%s|%s|\n' ---------------------- -------- ----------
for name in "${names[@]}"; do
  read -r status seconds < "$LOGS/$name.result"
  printf '| %-20s | %-6s | %8s |\n' "$name" "$([ "$status" = 0 ] && echo pass || echo FAIL)" "$seconds"
  [ "$status" = 0 ] || failed=$((failed + 1))
done
printf '| %-20s | %-6s | %8s |\n' total "$([ "$failed" = 0 ] && echo pass || echo "$failed fail")" "$total"
[ -f "$LOGS/warnings" ] && { echo; sed 's/^/Warning: /' "$LOGS/warnings"; }
exit $((failed > 0))
