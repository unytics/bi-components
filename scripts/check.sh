#!/usr/bin/env bash
# Every local check of the repository, from any checkout or git worktree, the way .github/workflows/tests.yml runs them.
# The cheapest checks first, and it stops at the first step that fails: the end of its log, then a table of the steps
# (those not run marked so), and an exit code that is not zero. --keep-going runs every step, failed or not. The output
# of each step is in .check/logs/<step>.log (gitignored).
#
#   1. doc-budget, changelog, lint-tests      seconds, no build: the word budgets, the fragments of changes/, and the
#                                             tests that read the source (LINT_TESTS below)
#   2. build, copy-python-assets
#   3. npm-test, npm-test-slow, python-tests, server-tests, mkdocs (and with --all streamlit-tests, open-webui-tests,
#      python-no-fastmcp), at once: the first that fails stops the others
#   4. browser-e2e, apps-e2e                  with --all or --e2e
#
#   scripts/check.sh                    the fast set: steps 1 to 3 (without the Python tests when only JavaScript changed
#                                       since main: JS_ONLY below; the CI runs them. --only js,python,docs has them)
#   scripts/check.sh --all              and the browser tests, the apps, Streamlit, Open WebUI, Python without fastmcp
#   scripts/check.sh --keep-going       every step even after a failure (the Python tests without -x too)
#   scripts/check.sh --only python      only one group (js, python, docs, e2e; several: --only js,docs)
#   scripts/check.sh --e2e              the fast set and the browser tests (ONLY="data table" scripts/check.sh --only e2e)
#   scripts/check.sh --no-fastmcp       the fast set and the Python tests in a venv without fastmcp (as the CI on 3.10)
#   scripts/check.sh --serial           the steps one after the other (by default those of step 3 run at once)
#   scripts/check.sh -v                 the output of each step as it runs, not only in its log (implies --serial)
#
# Before every step: node_modules (npm ci when missing or older than package-lock.json; offline, a link to the
# node_modules of the main checkout). Before the tests: npm run build, and the copies of dist/ and schema/ the Python
# package carries (python/setup.py copy). The Python steps use this checkout's package (PYTHONPATH=python/src) with the
# python3 of the PATH, which needs the requirements of the CI: pip install -r docs/examples/server/requirements.txt
# -r docs/examples/streamlit/requirements.txt httpx jsonschema pytest, and mkdocs-material mkdocs-redirects.
#
# npm test is split in three steps, each file in one of them: lint-tests, npm-test-slow (SLOW_TESTS, the files of
# several seconds) and npm-test (the others), so that a failure in a quick file shows in seconds.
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

# The tests of tests/ that read the files of the repository against a rule, need no build and take about a second
LINT_TESTS="babel_loose components_folders diagrams example_sources i18n validate_examples"
# The files of npm test that take several seconds: apart, so that the quick ones end first
SLOW_TESTS="conformance duckdb_host host_bridge iframe_bridge measures_engine outputs source_files supabase supabase_demo
  validate wrappers"

# The files the Python tests do not depend on, or so little that the CI is enough: the JavaScript, its styles and tests,
# the Markdown. Not src/outputs/ (the renderer Python runs) nor src/components/ (the attributes Python validates)
JS_ONLY='^(src/|packages/|tests/.*\.(mjs|html|js)$|docs/examples/server/static/|changes/|docs/.*\.md$|[^/]+\.md$)'
NOT_JS_ONLY='^src/(outputs|components)/'

groups="js,python,docs"
all=0 e2e=0 nofastmcp=0 verbose=0 serial=0 keepgoing=0 chosen=0
while [ $# -gt 0 ]; do
  case "$1" in
    --all) all=1; e2e=1; nofastmcp=1; groups="js,python,docs,e2e" ;;
    --e2e) e2e=1; groups="$groups,e2e" ;;
    --no-fastmcp) nofastmcp=1 ;;
    --only) shift; chosen=1; groups="${1:?--only takes js, python, docs or e2e}"
            case ",$groups," in *,e2e,*) e2e=1 ;; esac ;;
    --only=*) chosen=1; groups="${1#--only=}"; case ",$groups," in *,e2e,*) e2e=1 ;; esac ;;
    --keep-going|-k) keepgoing=1 ;;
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
# What changed since main: committed, not committed, not yet added. Nothing, or no origin/main: every test
only_js_changed() {
  local base changed
  base="$(git merge-base origin/main HEAD 2> /dev/null)" || return 1
  changed="$(git diff --no-renames --name-only "$base"; git ls-files --others --exclude-standard)"
  [ -n "$changed" ] || return 1
  ! grep -qvE "$JS_ONLY" <<< "$changed" && ! grep -qE "$NOT_JS_ONLY" <<< "$changed"
}
if [ "$chosen$all$nofastmcp" = 000 ] && only_js_changed; then
  groups="${groups/python,/}"
  echo "Only JavaScript changed since main: the Python tests are left to the CI (--only js,python,docs runs them)"
fi
wants() { case ",$groups," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }
# Fail fast inside the Python steps too: pytest and unittest stop at their first failure
if [ "$keepgoing" = 1 ]; then failfast=() unittest_failfast=(); else failfast=(-x) unittest_failfast=(-f); fi

rm -rf "$LOGS" && mkdir -p "$LOGS"

# --- the plan: stage <name> <function>... adds a stage, its steps run at once (one at a time with --serial or -v) ---

stages=()   # one entry per stage: "name function name function..."
names=()    # every step planned, in order
stage() {
  local i entry=""
  for ((i = 1; i <= $#; i += 2)); do entry+="${!i} "; local j=$((i + 1)); entry+="${!j} "; names+=("${!i}"); done
  stages+=("$entry")
}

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

# report <name>: its line, and the end of its log when it failed. Returns 1 when it failed
report() {
  local name="$1" status seconds; read -r status seconds < "$LOGS/$name.result"
  case "$status" in
    0) printf '%-22s pass  %ss\n' "$name" "$seconds" ;;
    stopped) printf '%-22s stopped after %ss (another step failed)\n' "$name" "$seconds" ;;
    *) printf '%-22s FAIL  %ss  (%s)\n' "$name" "$seconds" "$LOGS/$name.log"
       [ "$verbose" = 1 ] || tail -n 30 "$LOGS/$name.log" | sed 's/^/    /'
       return 1 ;;
  esac
}

# run_stage <name> <function>...: its steps; returns 1 when one failed. Unless --keep-going, the first failure stops
# the steps still running (their process groups) and launches no other
run_stage() {
  local failed=0 i
  if [ $# -le 2 ] || [ "$serial" = 1 ] || [ "$verbose" = 1 ]; then
    for ((i = 1; i <= $#; i += 2)); do
      local j=$((i + 1))
      [ "$verbose" = 1 ] && echo "== ${!i}"
      step "${!i}" "${!j}"; report "${!i}" || failed=1
      [ "$failed" = 1 ] && [ "$keepgoing" = 0 ] && break
    done
    return "$failed"
  fi
  # At once, each step in its own process group (set -m), so that stopping it stops what it started
  local pids=() running=() start; start=$(date +%s.%N)
  set -m
  for ((i = 1; i <= $#; i += 2)); do
    local j=$((i + 1))
    step "${!i}" "${!j}" & pids+=($!); running+=("${!i}")
  done
  set +m
  local left=${#pids[@]}
  while [ "$left" -gt 0 ]; do
    for i in "${!pids[@]}"; do
      [ -n "${pids[$i]}" ] && ! kill -0 "${pids[$i]}" 2> /dev/null || continue
      wait "${pids[$i]}" 2> /dev/null; pids[$i]=""; left=$((left - 1))
      report "${running[$i]}" || failed=1
    done
    if [ "$failed" = 1 ] && [ "$keepgoing" = 0 ] && [ "$left" -gt 0 ]; then
      local seconds; seconds=$(awk "BEGIN { printf \"%.1f\", $(date +%s.%N) - $start }")
      for i in "${!pids[@]}"; do
        [ -n "${pids[$i]}" ] || continue
        kill -TERM -- "-${pids[$i]}" 2> /dev/null; wait "${pids[$i]}" 2> /dev/null
        # Ended just before the signal: its own result stays
        [ -f "$LOGS/${running[$i]}.result" ] || echo "stopped $seconds" > "$LOGS/${running[$i]}.result"
        report "${running[$i]}" || true
      done
      left=0
    fi
    [ "$left" -gt 0 ] && sleep 0.2
  done
  return "$failed"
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

doc_budget() { "$PYTHON" scripts/doc_budget.py --strict; }
# The fragments of changes/ (and that CHANGELOG.md has no Unreleased section)
changelog() { node --test --test-reporter=spec tests/assemble_changelog.test.mjs; }
test_files() { local name; for name in $1; do printf 'tests/%s.test.mjs\n' "$name"; done; }
lint_tests() { test_files "$LINT_TESTS" | xargs node --test --test-reporter=spec; }

build() { npm run build; }
copy_python_assets() { "$PYTHON" python/setup.py copy && echo "dist/ and schema/ copied into python/src/bi_components"; }
# npm test (node --test "tests/*.test.mjs") without the files of changelog, lint-tests and npm-test-slow
npm_test() {
  local file skip; skip=" assemble_changelog $LINT_TESTS $(echo $SLOW_TESTS) "
  for file in tests/*.test.mjs; do
    case "$skip" in *" $(basename "$file" .test.mjs) "*) ;; *) printf '%s\n' "$file" ;; esac
  done | xargs node --test --test-reporter=spec
}
npm_test_slow() { test_files "$SLOW_TESTS" | xargs node --test --test-reporter=spec; }

python_tests() { "$PYTHON" -m pytest -q ${failfast[@]+"${failfast[@]}"} python/tests; }
# Separately from python/tests: together, their conftest files conflict
server_tests() { "$PYTHON" -m pytest -q ${failfast[@]+"${failfast[@]}"} docs/examples/server; }
streamlit_tests() { "$PYTHON" -m pytest -q ${failfast[@]+"${failfast[@]}"} docs/examples/streamlit; }
open_webui_tests() { "$PYTHON" -m unittest ${unittest_failfast[@]+"${unittest_failfast[@]}"} docs/examples/open-webui/test_open_webui.py; }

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
  (cd python && "$venv/bin/python" -m unittest ${unittest_failfast[@]+"${unittest_failfast[@]}"} discover tests)
}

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

echo "scripts/check.sh in $ROOT ($groups$([ "$nofastmcp" = 1 ] && echo ', no-fastmcp')$([ "$keepgoing" = 1 ] && echo ', keep going'))"
total_start=$(date +%s.%N)

stage node_modules node_modules
fast=()
wants docs && fast+=(doc-budget doc_budget)
wants js && fast+=(changelog changelog lint-tests lint_tests)
[ ${#fast[@]} -gt 0 ] && stage "${fast[@]}"
stage build build
if wants python || [ "$nofastmcp" = 1 ]; then stage copy-python-assets copy_python_assets; fi
# The tests, at once: none of them writes what another reads
tests=()
wants js && tests+=(npm-test npm_test npm-test-slow npm_test_slow)
if wants python; then
  tests+=(python-tests python_tests server-tests server_tests)
  [ "$all" = 1 ] && tests+=(streamlit-tests streamlit_tests open-webui-tests open_webui_tests)
fi
[ "$nofastmcp" = 1 ] && tests+=(python-no-fastmcp no_fastmcp_tests)
wants docs && tests+=(mkdocs mkdocs_build)
[ ${#tests[@]} -gt 0 ] && stage "${tests[@]}"
# The browsers after them, one after the other: the browser tests run in parts at once already
if [ "$e2e" = 1 ] && wants e2e; then
  stage browser-e2e browser_tests
  stage apps-e2e apps_tests
fi

failed=0
for entry in "${stages[@]}"; do
  [ "$failed" = 1 ] && [ "$keepgoing" = 0 ] && break
  # shellcheck disable=SC2086 (the names and functions of a stage hold no space)
  run_stage $entry || failed=1
done
total=$(awk "BEGIN { printf \"%.1f\", $(date +%s.%N) - $total_start }")

failures=0
echo
printf '| %-20s | %-7s | %8s |\n' step result seconds
printf '|%s|%s|%s|\n' ---------------------- --------- ----------
for name in "${names[@]}"; do
  if [ -f "$LOGS/$name.result" ]; then read -r status seconds < "$LOGS/$name.result"; else status=skipped seconds=-; fi
  case "$status" in
    0) result=pass ;;
    stopped) result=stopped ;;
    skipped) result="not run" ;;
    *) result=FAIL; failures=$((failures + 1)) ;;
  esac
  printf '| %-20s | %-7s | %8s |\n' "$name" "$result" "$seconds"
done
printf '| %-20s | %-7s | %8s |\n' total "$([ "$failures" = 0 ] && echo pass || echo "$failures fail")" "$total"
[ "$failures" -gt 0 ] && [ "$keepgoing" = 0 ] && echo && echo "Stopped at the first failure: scripts/check.sh --keep-going runs every step."
[ -f "$LOGS/warnings" ] && { echo; sed 's/^/Warning: /' "$LOGS/warnings"; }
exit $((failures > 0))
