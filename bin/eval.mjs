// bi-components eval: a set of cases (questions), the dashboards a model wrote for them, and their scores.
//
//   bi-components eval evals/public --answers evals/answers/reference-run --model reference-run
//   bi-components eval evals/public --command "my-model-cli" --model my-model --save-answers answers/my-model
//
// For each case: the answer (recorded, or asked to a command or a hook), checked by the validator, rendered in a
// headless browser in a sandboxed frame (embedDashboard), whose queries are answered by DuckDB on the data of the
// set and collected. The score is on those queries. Playwright and DuckDB are loaded only when a dashboard is
// rendered (not with --no-render). See docs/reference/evals.md.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateDashboard, SETUPS } from '../src/validate.js';
import { measuresDictionary, measuresText, measuresCapabilities } from '../src/measures.js';
import { MANIFEST, componentsReference } from '../src/manifest.js';
import { loadMeasures, queryMeasures } from '../src/connectors/measures_engine.js';
import { evalPrompt, extractDashboard, checkCase, caseResult, summary, markdownTable, regressions } from '../src/evals.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const USAGE = `Usage: bi-components eval <cases dir> --model <name> (--answers <dir> | --command "<shell command>" | --hook <file.mjs>) [options]

Scores the dashboards a model writes for the questions of a set of cases: validity (no validator error),
correctness (the queries a right answer sends are sent) and cost (characters and approximate tokens).

Where the answers come from (one of):
  --answers <dir>         Recorded answers: <dir>/<case id>.html, the HTML of each dashboard (or the whole
                          answer of the model: its \`\`\`html block is taken)
  --command "<command>"   A shell command run once per case: the prompt on its standard input (the system
                          prompt, a line ---, then the question), the answer on its standard output. Also in its
                          environment: BIC_EVAL_SYSTEM_FILE (a file with the system prompt), BIC_EVAL_QUESTION,
                          BIC_EVAL_CASE (the id) and BIC_EVAL_MODEL
  --hook <file.mjs>       A module whose default export is async ({ system, question, testCase, model }) => answer

Options:
  --model <name>          The name of the model, in the tables (default: the name of the answers dir, or "model")
  --save-answers <dir>    Write each answer to <dir>/<case id>.html: a run that can be replayed with --answers
  --out <dir>             Write <model>.json and <model>.md there (default: print the Markdown table)
  --baseline <file.json>  An earlier result of the same answers: exit 1 if a case that was valid is not anymore
  --only <text>           The cases whose id contains this text
  --engine <url>          The engine that answers the queries of the dashboards, instead of DuckDB on the data
                          of the set: one POST { "queries": { id: query } } per query, as <source-api> sends
  --no-render             Validity and cost only: no browser, no correctness
  --print-prompt          Print the system prompt of the set and stop
  --timeout <ms>          How long a dashboard may take to render (20000)
  --json                  Print the results as JSON

Rendering needs Playwright and DuckDB-WASM, not installed with bi-components:
  npm install --no-save playwright @duckdb/duckdb-wasm && npx playwright install chromium
`;

export class UsageError extends Error {}

function readJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  catch (error) {
    throw new UsageError(`${what}: cannot read ${file} as JSON (${error.message})`);
  }
}

function parse(args) {
  const options = { render: true, timeout: 20000, json: false, printPrompt: false };
  const dirs = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const [name, inline] = arg.startsWith('--') ? arg.split(/=(.*)/s) : [arg];
    const value = () => {
      const given = inline ?? args[index += 1];
      if (given === undefined) {
        throw new UsageError(`${name} needs a value`);
      }
      return given;
    };
    const keys = { '--engine': 'engine', '--model': 'model', '--answers': 'answers', '--command': 'command', '--hook': 'hook', '--save-answers': 'saveAnswers', '--out': 'out', '--baseline': 'baseline', '--only': 'only' };
    if (keys[name]) {
      options[keys[name]] = value();
    }
    else if (name === '--timeout') {
      options.timeout = Number(value());
      if (!(options.timeout > 0)) {
        throw new UsageError('--timeout is a number of milliseconds');
      }
    }
    else if (name === '--no-render') {
      options.render = false;
    }
    else if (name === '--json') {
      options.json = true;
    }
    else if (name === '--print-prompt') {
      options.printPrompt = true;
    }
    else if (arg.startsWith('-')) {
      throw new UsageError(`Unknown option: ${arg}`);
    }
    else {
      dirs.push(arg);
    }
  }
  if (dirs.length !== 1) {
    throw new UsageError('Which set of cases? Give its directory: bi-components eval evals/public ...');
  }
  const sources = ['answers', 'command', 'hook'].filter((key) => options[key]);
  if (sources.length !== 1 && !options.printPrompt) {
    throw new UsageError(sources.length ? `--${sources.join(' and --')}: one source of answers` : 'Where do the answers come from? --answers <dir>, --command "<command>" or --hook <file.mjs>');
  }
  options.model ??= options.answers ? path.basename(path.resolve(options.answers)) : 'model';
  return { dir: dirs[0], options };
}

// The set: suite.json, and its cases (cases.json, a list, and/or cases/*.json, one case each)
export function loadSuite(dir) {
  const file = path.join(dir, 'suite.json');
  if (!existsSync(file)) {
    throw new UsageError(`${dir} has no suite.json. See docs/reference/evals.md for the format of a set of cases`);
  }
  const suite = readJson(file, 'suite.json');
  const resolve = (relative) => path.resolve(dir, relative);
  const cases = [];
  if (existsSync(path.join(dir, 'cases.json'))) {
    cases.push(...readJson(path.join(dir, 'cases.json'), 'cases.json'));
  }
  if (existsSync(path.join(dir, 'cases'))) {
    for (const name of readdirSync(path.join(dir, 'cases')).filter((item) => item.endsWith('.json')).sort()) {
      cases.push(readJson(path.join(dir, 'cases', name), `cases/${name}`));
    }
  }
  const problems = cases.flatMap(checkCase);
  const ids = cases.map((item) => item.id);
  ids.filter((id, index) => ids.indexOf(id) !== index).forEach((id) => problems.push(`case ${id}: two cases have this id`));
  if (!cases.length) {
    problems.push('no case: cases.json (a list) or cases/*.json');
  }
  for (const key of ['prompt', 'measures']) {
    if (typeof suite[key] !== 'string') {
      problems.push(`suite.json: ${key} is the path of a file`);
    }
  }
  for (const testCase of cases.filter((item) => item && item.measures !== undefined)) {
    if (typeof testCase.measures !== 'string' || !existsSync(resolve(testCase.measures))) {
      problems.push(`case ${testCase.id}: measures is the path of a file of measures (JSON), from the folder of the set`);
    }
  }
  if (suite.engine !== undefined && !/^https?:\/\//.test(suite.engine)) {
    problems.push('suite.json: engine is the http(s) address of an engine that answers the queries of the components');
  }
  if (suite.setup !== undefined && !SETUPS.includes(suite.setup)) {
    problems.push(`suite.json: setup is one of ${SETUPS.join(', ')}`);
  }
  if (problems.length) {
    throw new UsageError(`The set of cases ${dir} is refused:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  }
  const data = Object.fromEntries(Object.entries(suite.data || {}).map(([table, file]) => [table, resolve(file)]));
  const version = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const template = readFileSync(resolve(suite.prompt), 'utf8');
  const today = suite.today || new Date().toISOString().slice(0, 10);
  // What a model is given for a file of measures: the system prompt, and the dictionary the validator checks
  const contexts = new Map();
  const contextOf = (measuresFile) => {
    if (!contexts.has(measuresFile)) {
      const measures = readJson(measuresFile, 'measures');
      const capabilities = measuresCapabilities(measures);
      // The reference leaves out what the engine of the measures and the frame refuse: table, where, the sources...
      const reference = componentsReference(MANIFEST, { version, capabilities, setup: suite.setup || 'sandbox' });
      contexts.set(measuresFile, {
        measures,
        system: evalPrompt(template, { reference, dictionary: measuresText(measures), today }),
        // figures: a figure typed in a commentary is a warning, as in a conversation
        validation: { setup: suite.setup || 'sandbox', dictionary: measuresDictionary(measures), capabilities, figures: true },
      });
    }
    return contexts.get(measuresFile);
  };
  const base = contextOf(resolve(suite.measures));
  return {
    name: suite.name || path.basename(path.resolve(dir)),
    suite, cases, data,
    measures: base.measures,
    system: base.system,
    // The file of measures of the set, or the case's own
    context: (testCase) => (testCase.measures ? contextOf(resolve(testCase.measures)) : base),
  };
}

// ------------------------------------------------------------------ answers

function runCommand(command, input, env, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`no answer after ${timeout / 1000} s`)); }, timeout);
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(out);
      }
      else {
        reject(new Error(`exit code ${code}${err.trim() ? `: ${err.trim().slice(0, 500)}` : ''}`));
      }
    });
    child.stdin.on('error', () => {});  // a command that does not read its input
    child.stdin.end(input);
  });
}

async function answerSource(options, set) {
  if (options.answers) {
    return async (testCase) => {
      const file = path.join(options.answers, `${testCase.id}.html`);
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    };
  }
  if (options.hook) {
    const hook = (await import(pathToFileURL(path.resolve(options.hook)).href)).default;
    if (typeof hook !== 'function') {
      throw new UsageError(`--hook: ${options.hook} has no default export that is a function`);
    }
    return (testCase) => hook({ system: set.context(testCase).system, question: testCase.question, testCase, model: options.model });
  }
  const folder = mkdtempSync(path.join(os.tmpdir(), 'bic-eval-'));
  const systemFile = path.join(folder, 'system.md');
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  return (testCase) => {
    const { system } = set.context(testCase);
    writeFileSync(systemFile, system);
    return runCommand(options.command, `${system}\n---\n${testCase.question}\n`, {
      BIC_EVAL_SYSTEM_FILE: systemFile, BIC_EVAL_QUESTION: testCase.question, BIC_EVAL_CASE: testCase.id, BIC_EVAL_MODEL: options.model,
    }, 10 * 60 * 1000);
  };
}

// ------------------------------------------------------------------ rendering

// A package that bi-components does not install: from the project that runs the command, or next to this file
function resolveOptional(name) {
  // /opt/node-tools: where some images keep their global packages (as in tests/e2e/harness.mjs)
  for (const from of [path.join(process.cwd(), 'noop.js'), import.meta.url, '/opt/node-tools/noop.js']) {
    try {
      return createRequire(from).resolve(name);
    }
    catch {
      // the next place
    }
  }
  return null;
}

const requireOptional = (name) => {
  const file = resolveOptional(name);
  return file ? createRequire(import.meta.url)(file) : null;
};

// DuckDB in Node, on the files of the set: one view per table
async function startDuckDB(data) {
  const file = resolveOptional('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  if (!file) {
    throw new UsageError('Rendering needs DuckDB-WASM: npm install --no-save @duckdb/duckdb-wasm (or --no-render)');
  }
  const duckdb = createRequire(import.meta.url)(file);
  const dist = path.dirname(file);
  const db = await duckdb.createDuckDB({
    mvp: { mainModule: path.join(dist, 'duckdb-mvp.wasm'), mainWorker: path.join(dist, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(dist, 'duckdb-eh.wasm'), mainWorker: path.join(dist, 'duckdb-node-eh.worker.cjs') },
  }, new duckdb.ConsoleLogger(duckdb.LogLevel.ERROR), duckdb.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true, castTimestampToDate: true } });
  const connection = db.connect();
  for (const [table, file] of Object.entries(data)) {
    connection.query(`create view "${table}" as select * from '${file.replace(/'/g, "''")}'`);  // CSV, Parquet or JSON, by its extension
  }
  // Plain rows: dates as ISO strings (Arrow type 8 is a date, in milliseconds), no BigInt
  return (sql) => {
    const table = connection.query(sql);
    const fields = table.schema.fields;
    return table.toArray().map((record) => Object.fromEntries(fields.map((field) => {
      let value = record[field.name];
      if (value !== null && value !== undefined && field.type.typeId === 8) {
        const iso = new Date(Number(value)).toISOString();
        value = iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
      }
      return [field.name, typeof value === 'bigint' ? Number(value) : value];
    })));
  };
}

const HOST_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>eval</title></head>
<body style="margin:0"><div id="host" style="width:1200px;height:4000px"></div>
<script type="module">
import { embedDashboard } from '/dist/bi-components-host.js';
window.bicLoad = (html, state, lang, params) => {
  window.bicDashboard = embedDashboard(document.getElementById('host'), {
    html, state, lang,
    // The params of the file of measures, written on a component (param-returning_only="true"); the engine checks them again
    sanitizeParams: (asked) => Object.fromEntries(Object.entries(asked).filter(([name]) => params.includes(name))),
    // As a Host does: the options of the page that the engine reads as params (<option-filter option="...">) go with the query
    resolveQuery: async (spec) => JSON.parse(await window.bicAnswer(JSON.stringify(spec), JSON.stringify(window.bicDashboard.state.options || {}))),
    onEvent: (event) => window.bicEvent(JSON.stringify(event)),
  });
};
window.bicHostReady = true;
</script></body></html>`;

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

function startServer() {
  const server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname === '/host.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(HOST_PAGE);
      return;
    }
    const file = path.join(ROOT, pathname);
    if (!pathname.startsWith('/dist/') || !file.startsWith(path.join(ROOT, 'dist')) || !existsSync(file)) {
      response.writeHead(404).end('Not found');
      return;
    }
    // The frame of the dashboard has an opaque origin: it loads its modules with CORS
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
    response.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

// An engine of your own, over HTTP: the protocol of <source-api> (one batch per POST), with one query per batch
function httpEngine(url) {
  let sequence = 0;
  return async (spec) => {
    const id = `q${++sequence}`;
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: { [id]: spec } }) });
    const body = await response.json().catch(() => null);
    const answer = body?.answers?.[id];
    if (!response.ok || !answer) {
      throw new Error(body?.detail || body?.error || `the engine answered HTTP ${response.status}`);
    }
    if (answer.error) {
      throw new Error(answer.error);
    }
    return { rows: answer.rows, meta: answer.meta };
  };
}

export async function startRenderer(set, { timeout, engine: engineUrl }) {
  if (!existsSync(path.join(ROOT, 'dist', 'bi-components-host.js'))) {
    throw new UsageError('dist/ is missing: npm run build');
  }
  const playwright = requireOptional('playwright');
  if (!playwright) {
    throw new UsageError('Rendering needs Playwright: npm install --no-save playwright && npx playwright install chromium (or --no-render)');
  }
  // Who answers the queries: the engine of the set (or of --engine), else DuckDB on its data with its file of measures
  const engineAddress = engineUrl || set.suite.engine;
  let answer;
  if (engineAddress) {
    answer = httpEngine(engineAddress);
  }
  else {
    if (!Object.keys(set.data).length) {
      throw new UsageError('Who answers the queries? Give data in suite.json ({ "orders": "orders.csv" }), or engine, or --engine <url>');
    }
    const run = await startDuckDB(set.data);
    const table = Object.keys(set.data)[0];
    const models = new Map();  // a file of measures -> its model
    answer = (spec, measures) => {
      if (!models.has(measures)) {
        models.set(measures, loadMeasures(measures, { defaults: { table } }));
      }
      return queryMeasures(models.get(measures), spec, async (sql) => run(sql));
    };
  }
  const { server, url } = await startServer();
  const browser = await playwright.chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  if (set.suite.today) {
    await context.clock.setFixedTime(new Date(`${set.suite.today}T12:00:00`));  // the presets of the periods count from it
  }

  async function render(html, testCase) {
    const { measures } = set.context(testCase);
    const paramNames = Object.keys(measures.params || {});
    const page = await context.newPage();
    const queries = [];
    const refused = [];
    const renderErrors = [];
    let pending = 0;
    let ready = false;
    let lastActivity = Date.now();
    page.on('pageerror', (error) => renderErrors.push(error.message));
    await page.exposeFunction('bicAnswer', async (text, optionsText) => {
      const spec = JSON.parse(text);
      const options = JSON.parse(optionsText);
      const params = Object.fromEntries(paramNames.filter((name) => name in options).map((name) => [name, options[name]]));
      if (Object.keys(params).length) {
        spec.params = { ...params, ...spec.params };
      }
      queries.push(spec);
      pending += 1;
      lastActivity = Date.now();
      try {
        const { rows, meta } = await answer(spec, measures);
        return JSON.stringify({ rows, meta });
      }
      finally {
        pending -= 1;
        lastActivity = Date.now();
      }
    });
    await page.exposeFunction('bicEvent', (text) => {
      const event = JSON.parse(text);
      lastActivity = Date.now();
      if (event.type === 'ready') {
        ready = true;
      }
      else if (event.type === 'query_refused') {
        refused.push(event.error);
      }
      else if (event.type === 'runtime_error') {
        renderErrors.push(event.message);
      }
    });
    await page.goto(`${url}/host.html`);
    await page.waitForFunction(() => window.bicHostReady === true);
    await page.evaluate(([body, state, lang, params]) => window.bicLoad(body, state, lang, params), [html, set.suite.state || {}, testCase.lang || 'en', paramNames]);
    const started = Date.now();
    // Settled: no query is running and nothing happened for a moment, once the frame said it was ready (a page
    // with no component never says it: then a longer moment)
    while (pending > 0 || Date.now() - lastActivity < (ready ? 600 : 3000)) {
      if (Date.now() - started > timeout) {
        renderErrors.push(`still loading after ${timeout / 1000} s`);
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // The components that show an error, in the frame of the dashboard (nested in the one embedDashboard makes)
    for (const frame of page.frames().slice(1)) {
      const errors = await frame.evaluate(() => {
        const all = (root, found = []) => {
          for (const element of root.querySelectorAll('*')) {
            found.push(element);
            if (element.shadowRoot) {
              all(element.shadowRoot, found);
            }
          }
          return found;
        };
        return all(document).filter((element) => element.dataset?.state === 'error')
          .map((element) => `<${element.localName}>: ${(element.shadowRoot?.querySelector('.bic-body') || element).textContent.replace(/\s+/g, ' ').trim().slice(0, 200)}`);
      }).catch(() => []);
      renderErrors.push(...errors);
    }
    await page.close();
    return { queries, refused, renderErrors: [...new Set(renderErrors)] };
  }

  async function close() {
    await browser.close();
    server.close();
  }
  return { render, close };
}

// ------------------------------------------------------------------ the run

export async function runEval(dir, options) {
  const set = loadSuite(dir);
  if (options.printPrompt) {
    return { system: set.system };
  }
  const cases = set.cases.filter((testCase) => !options.only || testCase.id.includes(options.only));
  const answer = await answerSource(options, set);
  const renderer = options.render ? await startRenderer(set, options) : null;
  const results = [];
  try {
    for (const testCase of cases) {
      let raw = null;
      let failure = null;
      try {
        raw = await answer(testCase);
      }
      catch (error) {
        failure = error.message;
      }
      const html = raw === null || raw === undefined ? '' : extractDashboard(raw);
      if (options.saveAnswers && html) {
        mkdirSync(options.saveAnswers, { recursive: true });
        writeFileSync(path.join(options.saveAnswers, `${testCase.id}.html`), `${html}\n`);
      }
      const { system, validation } = set.context(testCase);
      const checked = html ? validateDashboard(html, validation) : null;
      const rendered = html && renderer ? await renderer.render(html, testCase) : { queries: [], refused: [], renderErrors: [] };
      const row = caseResult({
        testCase, html, prompt: `${system}\n${testCase.question}`, answer: raw ?? '', validation: checked,
        queries: rendered.queries, refused: rendered.refused, renderErrors: rendered.renderErrors,
        dataRange: set.suite.data_range || null, rendered: Boolean(renderer), answerError: failure,
      });
      results.push(row);
      if (!options.json) {
        process.stderr.write(`${row.id}: ${row.answered ? (row.valid ? 'valid' : 'invalid') : `no answer${failure ? ` (${failure})` : ''}`}${row.correctness === null ? '' : `, correctness ${row.correctness.toFixed(2)}`}\n`);
      }
    }
  }
  finally {
    await renderer?.close();
  }
  const total = summary(results, { model: options.model, set: set.name });
  return { summary: total, results, markdown: markdownTable(total, results) };
}

export async function evalCommand(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  const { dir, options } = parse(args);
  const output = await runEval(dir, options);
  if (options.printPrompt) {
    console.log(output.system);
    return 0;
  }
  const { summary: total, results, markdown } = output;
  if (options.out) {
    mkdirSync(options.out, { recursive: true });
    const name = options.model.replace(/[^\w.-]+/g, '_');
    writeFileSync(path.join(options.out, `${name}.json`), `${JSON.stringify({ summary: total, results }, null, 2)}\n`);
    writeFileSync(path.join(options.out, `${name}.md`), markdown);
  }
  console.log(options.json ? JSON.stringify({ summary: total, results }, null, 2) : markdown);
  if (options.baseline) {
    const { invalid, lower } = regressions(readJson(options.baseline, '--baseline'), results);
    for (const item of lower) {
      console.error(`lower correctness: ${item.id} ${item.before} -> ${item.after}`);
    }
    for (const item of invalid) {
      console.error(`no longer valid: ${item.id}: ${item.errors.map((error) => `${error.code} ${error.message}`).join('; ')}`);
    }
    if (invalid.length) {
      console.error(`${invalid.length} answer(s) valid in ${options.baseline} are not anymore`);
      return 1;
    }
  }
  return 0;
}
