#!/usr/bin/env node
// The command of BI Components. Seven commands:
//
//   bi-components validate <file.html | -> [--components file.mjs] [--bundle file.manifest.json] [--setup page|backend|sandbox] [--dictionary file.json | --measures file.json] [--tables file.json] [--date-columns orders=date | file.json] [--capabilities file.json] [--json]
//
// checks the HTML of a dashboard (src/validate.js) and prints one line per problem, or JSON with --json.
// Exit code: 0 when the dashboard has no error, 1 when it has one, 2 for a wrong usage.
//
//   bi-components test-engine <url> [--header "Authorization: Bearer ..."] [--body '{...}'] [--capabilities file.json] [--measure name] [--dimension name] [--comparison name] [--json]
//
// runs the conformance suite (src/conformance.js) against the <source-api> endpoint of an engine and prints one
// line per case: pass, fail or skip, with the reason. Exit code: 0 when no case fails, 1 when one does, 2 for a
// wrong usage.
//
//   bi-components eval <cases dir> --model <name> (--answers <dir> | --command "..." | --hook file.mjs) [--out dir] [--baseline file.json]
//
// scores the dashboards a model writes for a set of questions (bin/eval.mjs): validity, correctness of the queries
// they send, cost. Exit code: 0, or 1 when --baseline finds an answer that is not valid anymore, 2 for a wrong usage.
//
//   bi-components check-supabase --db-url <postgres url> [--json]
//
// audits a Supabase project that answers the components with sql/supabase/install.sql (bin/check_supabase.mjs).
// Exit code: 0 when no check fails, 1 when one does, 2 for a wrong usage.
//
//   bi-components reference [--components file.mjs] [--bundle file.manifest.json] [--define]
//
// prints the reference of the tags a model reads (componentsReference, src/manifest.js; dist/components-reference.txt),
// with the components of --components, defined outside the library, or those of a bundle of your own (--bundle).
//
//   bi-components bundle entry.js -o dist/bi-components-acme.js
//
// builds a page bundle of your own, with the components of the library it imports and its own, and its manifest
// (bin/bundle.mjs, docs/reference/bundle.md). Exit code: 0, 1 when the bundle cannot be built, 2 for a wrong usage.
//
//   bi-components manifest --components file.mjs > components.json
//
// prints, as JSON, the components of --components as the Python package reads them (validate, the reference, the
// outputs): { contract, library_version, tags, components }, docs/reference/define.md.
//
//   bi-components render plan <file.html> [--today ...] | bi-components render <file.html> --answers answers.json
//
// renders the outputs a document declares (bin/render.mjs): email, Teams, Slack, Google Chat, Excel, PNG.
// Exit code: 0, 1 when an asked output has an error, 2 for a wrong usage.
import { readFileSync } from 'node:fs';
import { validateDashboard, SETUPS } from '../src/validate.js';
import { bundleManifest, componentsReference } from '../src/manifest.js';
import { measuresDictionary } from '../src/measures.js';
import { CONTRACT, checkContract } from '../src/capabilities.js';
import { definitions } from '../src/registry.js';
import { componentsData } from '../src/outputs/kinds.js';
import { testEngine, httpEngine } from '../src/conformance.js';
import { evalCommand, USAGE as EVAL_USAGE, UsageError as EvalUsageError } from './eval.mjs';
import { checkSupabaseCommand, USAGE as CHECK_SUPABASE_USAGE, UsageError as CheckSupabaseUsageError } from './check_supabase.mjs';
import { USAGE as RENDER_USAGE, UsageError as RenderUsageError } from './render.mjs';
import { loadComponents as loadComponentFiles } from './components.mjs';
import { USAGE as BUNDLE_USAGE, bundleCommand } from './bundle.mjs';

const USAGE = `Usage: bi-components validate <file.html | -> [options]
       bi-components test-engine <url> [options]
       bi-components eval <cases dir> --model <name> (--answers <dir> | --command "..." | --hook file.mjs) [options]
       bi-components check-supabase --db-url <postgres url> [--json]
       bi-components reference [--components file.mjs] [--bundle file.manifest.json] [--define]
       bi-components manifest --components file.mjs
       bi-components bundle <entry.js> -o <folder>/bi-components-<name>.js
       bi-components render plan <file.html> | bi-components render <file.html> --answers answers.json [options]

bi-components validate --help, bi-components test-engine --help, bi-components eval --help,
bi-components check-supabase --help, bi-components render --help, bi-components bundle --help: the options of each.
`;

const VALIDATE_USAGE = `Usage: bi-components validate <file.html | -> [options]

Checks the HTML of a dashboard: missing attributes, tags not closed, wrong values, and (warnings) attributes and custom elements the components do not know.
"-" reads the standard input.

Options:
  --components file.mjs          Components defined outside the library (BIComponents.define): a module whose default
                                 export is a function ({ define, attributes, Component }) that defines them. Repeat it
                                 for several. Their tags, attributes and checks are then known.
  --bundle file.manifest.json    The manifest of a bundle of your own (bi-components bundle writes it next to the
                                 bundle): its components are known, and a component of the library it does not hold
                                 is an error (not-in-bundle)
  --setup page|backend|sandbox   Where the dashboard runs. With sandbox, what a sandboxed frame refuses is reported.
  --dictionary file.json         { "measures": [...], "dimensions": [...], "attributes": [...] }: the names the server knows
  --measures file.json           A file of measures, in JSON: its names and synonyms are the dictionary.
                                 For a YAML file: python -m bi_components measures measures.yaml --json > measures.json
  --tables file.json             { "table": ["column", ...] }: the tables and columns of the SQL expressions
  --date-columns orders=date,returns=day
                                 The date column of the tables the page does not declare, or a JSON file
                                 { "table": "column" } (for a date column written with a comma)
  --capabilities file.json       What the engine answered to { "mode": "capabilities" }, or that answer: the modes,
                                 comparisons and params it accepts are checked, and its dictionary and tables are
                                 used when --dictionary, --measures and --tables are not given
  --json                         Print { ok, errors, warnings } as JSON
`;

const REFERENCE_USAGE = `Usage: bi-components reference [--components file.mjs] [--bundle file.manifest.json] [--define]

Prints the reference of the tags a model reads to write a dashboard (dist/components-reference.txt).

Options:
  --components file.mjs          Components defined outside the library, as for validate: their entries are printed
                                 with those of the library. Repeat it for several.
  --bundle file.manifest.json    The manifest of a bundle of your own: its components, and those of the library it
                                 holds only
  --define                       Ends with how a dashboard defines a component of its own when no tag fits, for a
                                 Host that shows such dashboards (docs/reference/define.md). Not by default.
`;

// --components file.mjs, repeated, and --bundle file.json for the commands that take it: the files, no other option
function componentFiles(args, { bundle: takesBundle = false } = {}) {
  const files = [];
  let bundle = null;
  for (let index = 0; index < args.length; index += 1) {
    const [name, inline] = args[index].split(/=(.*)/s);
    if (name !== '--components' && !(takesBundle && name === '--bundle')) {
      throw new UsageError(`Unknown option ${args[index]}`);
    }
    const given = inline ?? args[index += 1];
    if (given === undefined) {
      throw new UsageError(`${name} needs a value`);
    }
    if (name === '--bundle') {
      bundle = readBundleFile(given);
    }
    else {
      files.push(given);
    }
  }
  return takesBundle ? { files, bundle } : files;
}

const libraryVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// --bundle file.manifest.json: the manifest of a bundle of your own, checked (src/bundle.js)
function readBundleFile(file) {
  const bundle = readJson(file, '--bundle');
  try {
    bundleManifest(bundle);
  }
  catch (error) {
    throw new UsageError(`--${error.message}`);
  }
  return bundle;
}

async function reference(args) {
  const define = args.includes('--define');
  const { files, bundle } = componentFiles(args.filter((arg) => arg !== '--define'), { bundle: true });
  await loadComponents(files);
  process.stdout.write(componentsReference(bundle ? bundleManifest(bundle) : undefined, { version: libraryVersion(), define }));
  return 0;
}

const MANIFEST_USAGE = `Usage: bi-components manifest --components file.mjs [--components other.mjs]

Prints, as JSON, the components a module defines outside the library (BIComponents.define), for the Python package:
its validator, the reference of its MCP server and prompts, and the checks of its outputs read them without Node.
  { "contract": ${CONTRACT}, "library_version": "...", "tags": { tag: its manifest }, "components": { tag: { level,
    verdicts, shape, block, parts, problems } } }
A file of another contract, or of none, is refused by the package: write it again with the version it runs.

Options:
  --components file.mjs          The module, as for validate. Repeat it for several.
`;

async function manifest(args) {
  const files = componentFiles(args);
  if (!files.length) {
    throw new UsageError('--components file.mjs: the module of the components (those of the library are in dist/bi-components.manifest.json)');
  }
  await loadComponents(files);
  const defined = definitions().filter((definition) => !definition.builtin);
  const tags = Object.fromEntries(defined.map((definition) => [definition.tag, definition.manifest]));
  const document = { contract: CONTRACT, library_version: libraryVersion(), tags, components: componentsData(defined, { layout: false }) };
  process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
  return 0;
}

const TEST_ENGINE_USAGE = `Usage: bi-components test-engine <url> [options]

Runs the conformance suite against an engine: the queries the components send, POSTed to <url> as <source-api>
sends them ({ "queries": { id: query } }), and checks of the answers. It asks the capabilities first, and takes the
names from them (the first measure, the first dimension). A case the engine does not claim is skipped.
No value is expected: it runs on any data. See https://unytics.io/bi-components/reference/query-contract/#test-your-engine

Options:
  --header "Name: value"         A header of every request, such as "Authorization: Bearer ...". Repeat it for several.
  --body '{"profile": "..."}'    Fields sent next to "queries" in every request (the body attribute of <source-api>),
                                 as JSON, or @file.json
  --capabilities file.json       The capabilities to use, for an engine that does not answer { "mode": "capabilities" }
  --measure name                 The measure of the cases, instead of the first one of the capabilities
  --dimension name               The dimension of the cases, instead of the first one
  --comparison name              The comparison of the case "comparison", instead of prev_period, yoy or mom
  --timeout seconds              How long to wait for each request (30)
  --json                         Print { ok, url, names, results } as JSON

Exit code: 0 when no case fails, 1 when one does, 2 for a wrong usage.
`;

class UsageError extends Error {}

function readJson(file, option) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  catch (error) {
    throw new UsageError(`${option}: cannot read ${file} as JSON (${error.message})`);
  }
}

// --date-columns orders=date,returns=day, or a JSON file
function dateColumns(given) {
  if (/\.json$/i.test(given)) {
    return readJson(given, '--date-columns');
  }
  const pairs = given.split(',').map((pair) => pair.split('=').map((word) => word.trim()));
  if (pairs.some((pair) => pair.length !== 2 || !pair[0] || !pair[1])) {
    throw new UsageError(`--date-columns is table=column, separated by commas: --date-columns orders=date,returns=day (not "${given}")`);
  }
  return Object.fromEntries(pairs);
}

// No dependency: the arguments are read by hand
function parse(args) {
  const options = { json: false, components: [] };
  const files = [];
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
    if (name === '--json') {
      options.json = true;
    }
    else if (name === '--components') {
      options.components.push(value());
    }
    else if (name === '--bundle') {
      options.bundle = readBundleFile(value());
    }
    else if (name === '--setup') {
      options.setup = value();
      if (!SETUPS.includes(options.setup)) {
        throw new UsageError(`--setup is one of: ${SETUPS.join(', ')}`);
      }
    }
    else if (name === '--dictionary' || name === '--measures') {
      if (options.dictionary) {
        throw new UsageError('--dictionary or --measures: one of the two');
      }
      const file = value();
      if (name === '--measures' && /\.ya?ml$/i.test(file)) {
        throw new UsageError(`--measures reads JSON. Write it with: python -m bi_components measures ${file} --json > measures.json`);
      }
      const json = readJson(file, name);
      try {
        options.dictionary = name === '--measures' ? measuresDictionary(json) : json;
      }
      catch (error) {
        throw new UsageError(`--${error.message}`);
      }
    }
    else if (name === '--tables') {
      options.tables = readJson(value(), name);
    }
    else if (name === '--capabilities') {
      const json = readJson(value(), name);
      const answer = json && typeof json === 'object' && 'capabilities' in json;  // the answer, or what it holds
      if (answer) {
        try {
          checkContract(json.contract, 'capabilities');
        }
        catch (error) {
          throw new UsageError(`--${error.message}`);
        }
      }
      options.capabilities = answer ? json.capabilities : json;
    }
    else if (name === '--date-columns') {
      options.dateColumns = dateColumns(value());
    }
    else if (arg !== '-' && arg.startsWith('-')) {
      throw new UsageError(`Unknown option: ${arg}`);
    }
    else {
      files.push(arg);
    }
  }
  if (files.length !== 1) {
    throw new UsageError(files.length ? 'One file at a time' : 'Which file? Give a file, or - for the standard input');
  }
  return { file: files[0], options };
}

const loadComponents = (files) => loadComponentFiles(files, UsageError);


async function validate(args) {
  const { file, options: { json, components, ...options } } = parse(args);
  await loadComponents(components);
  let html;
  try {
    html = readFileSync(file === '-' ? 0 : file, 'utf8');
  }
  catch (error) {
    throw new UsageError(`Cannot read ${file}: ${error.message}`);
  }
  let result;
  try {
    result = validateDashboard(html, options);
  }
  catch (error) {
    if (error instanceof TypeError && /^(dictionary|tables|dateColumns|capabilities)( is |: )/.test(error.message)) {
      throw new UsageError(`--${error.message.replace(/^dateColumns/, 'date-columns')}`);  // a JSON file of another shape
    }
    throw error;
  }
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  }
  else {
    const name = file === '-' ? '<stdin>' : file;
    const line = (level) => (problem) => console.log(`${name}:${problem.line}  ${level}  ${problem.code}  ${problem.message}`);
    result.errors.forEach(line('error'));
    result.warnings.forEach(line('warning'));
    const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
    console.log(result.errors.length || result.warnings.length ? `${count(result.errors.length, 'error')}, ${count(result.warnings.length, 'warning')}` : `${name}: no problem found`);
  }
  return result.ok ? 0 : 1;
}

// test-engine: the arguments, read by hand as those of validate
function parseTestEngine(args) {
  const options = { json: false, headers: {}, body: {}, timeoutMs: 30000 };
  const urls = [];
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
    if (name === '--json') {
      options.json = true;
    }
    else if (name === '--header') {
      const header = value();
      const colon = header.indexOf(':');
      if (colon < 1) {
        throw new UsageError(`--header is "Name: value", such as --header "Authorization: Bearer ..." (not "${header}")`);
      }
      options.headers[header.slice(0, colon).trim()] = header.slice(colon + 1).trim();
    }
    else if (name === '--body') {
      const given = value();
      let body;
      if (given.startsWith('@')) {
        body = readJson(given.slice(1), '--body');
      }
      else {
        try {
          body = JSON.parse(given);
        }
        catch (error) {
          throw new UsageError(`--body is JSON, or @file.json (${error.message})`);
        }
      }
      if (!body || typeof body !== 'object' || Array.isArray(body) || 'queries' in body) {
        throw new UsageError('--body is an object of the fields sent next to "queries", such as {"profile": "manager"}');
      }
      options.body = body;
    }
    else if (name === '--capabilities') {
      options.capabilities = readJson(value(), name);
    }
    else if (name === '--measure' || name === '--dimension' || name === '--comparison') {
      options[name.slice(2)] = value();
    }
    else if (name === '--timeout') {
      const seconds = Number(value());
      if (!(seconds > 0)) {
        throw new UsageError('--timeout is a number of seconds, above 0');
      }
      options.timeoutMs = seconds * 1000;
    }
    else if (arg.startsWith('-')) {
      throw new UsageError(`Unknown option: ${arg}`);
    }
    else {
      urls.push(arg);
    }
  }
  if (urls.length !== 1) {
    throw new UsageError(urls.length ? 'One address at a time' : 'Which engine? Give the address of its <source-api> endpoint: http://localhost:8000/api/queries');
  }
  try {
    const url = new URL(urls[0]);
    if (!/^https?:$/.test(url.protocol)) {
      throw new Error();
    }
  }
  catch {
    throw new UsageError(`The address of the engine is http:// or https://, not "${urls[0]}"`);
  }
  return { url: urls[0], options };
}

const MARKS = { pass: 'pass', fail: 'FAIL', skip: 'skip' };

async function testEngineCommand(args) {
  const { url, options: { json, headers, body, timeoutMs, ...options } } = parseTestEngine(args);
  const schema = JSON.parse(readFileSync(new URL('../schema/answer.schema.json', import.meta.url), 'utf8'));
  let report;
  try {
    report = await testEngine(httpEngine(url, { headers, body, timeoutMs }), { ...options, schema });
  }
  catch (error) {
    if (error instanceof TypeError && /^capabilities: /.test(error.message)) {
      throw new UsageError(`--${error.message}`);  // the file given with --capabilities
    }
    throw error;
  }
  if (json) {
    console.log(JSON.stringify({ url, ...report }, null, 2));
  }
  else {
    const width = Math.max(...report.results.map((result) => result.id.length));
    for (const result of report.results) {
      console.log(`${MARKS[result.status]}  ${result.id.padEnd(width)}  ${result.reason}`);
      // What a passing case saw and is worth a look (a variation on another base): shown under it, never a failure
      for (const note of result.notes || []) {
        console.log(`${' '.repeat(8 + width)}note: ${note}`);
      }
    }
    const count = (status) => report.results.filter((result) => result.status === status).length;
    console.log(`${url}: ${count('pass')} passed, ${count('fail')} failed, ${count('skip')} skipped`);
  }
  return report.ok ? 0 : 1;
}

// eval: its own module, whose usage errors are those of this command
async function evaluate(args) {
  try {
    return await evalCommand(args);
  }
  catch (error) {
    throw error instanceof EvalUsageError ? new UsageError(error.message) : error;
  }
}

// check-supabase: its own module, whose usage errors are those of this command
async function checkSupabase(args) {
  try {
    return await checkSupabaseCommand(args);
  }
  catch (error) {
    throw error instanceof CheckSupabaseUsageError ? new UsageError(error.message) : error;
  }
}

// bundle: its own module (it needs esbuild, from the project that builds the bundle)
async function bundle(args) {
  return bundleCommand(args, UsageError);
}

// render: its own module, loaded when asked (it reads the outputs, and loads ECharts and resvg for images)
async function render(args) {
  const { renderCommand } = await import('./render.mjs');
  try {
    const code = await renderCommand(args);
    // Exit at once, once stdout is written out: nothing of a render (WebAssembly, ECharts) may keep the process alive
    await new Promise((resolve) => process.stdout.write('', resolve));
    process.exit(code);
  }
  catch (error) {
    throw error instanceof RenderUsageError ? new UsageError(error.message) : error;
  }
}

const COMMANDS = { validate: [validate, VALIDATE_USAGE], 'test-engine': [testEngineCommand, TEST_ENGINE_USAGE], eval: [evaluate, EVAL_USAGE], 'check-supabase': [checkSupabase, CHECK_SUPABASE_USAGE], reference: [reference, REFERENCE_USAGE], manifest: [manifest, MANIFEST_USAGE], render: [render, RENDER_USAGE], bundle: [bundle, BUNDLE_USAGE] };

const [command, ...args] = process.argv.slice(2);
const [run, usage] = COMMANDS[command] || [null, USAGE];
try {
  if (run && !args.includes('--help') && !args.includes('-h')) {
    process.exitCode = await run(args);
  }
  else if (run || command === '--help' || command === '-h' || command === 'help') {
    console.log(usage);
  }
  else {
    throw new UsageError(command ? `Unknown command: ${command}` : 'Which command?');
  }
}
catch (error) {
  if (!(error instanceof UsageError)) {
    throw error;
  }
  console.error(`${error.message}\n\n${usage}`);
  process.exitCode = 2;
}
