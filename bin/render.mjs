// bi-components render: the outputs of a document (src/outputs/). Two steps, the host running the queries between:
//
//   bi-components render plan page.html --today 2026-12-14 [--timezone Europe/Paris] [--output teams] > plan.json
//   bi-components render page.html --answers answers.json [--output email] [--link https://...] [--out dir/] [--json]
//   bi-components render --stdin       one JSON request on stdin, one JSON result on stdout (files in base64)
//
// Exit code: 0, 1 when an asked output has an error, 2 for a wrong usage. The process exits as soon as it is done.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { planOutputs, renderOutputs, handleRequest } from '../src/outputs/index.js';
import { loadComponents } from './components.mjs';
import { readBundle } from '../src/bundle.js';

export class UsageError extends Error {}

export const USAGE = `Usage: bi-components render plan <file.html | -> [--today YYYY-MM-DD] [--timezone zone] [--output id|kind ...] [--answers answers.json]
       bi-components render <file.html | -> --answers answers.json [options]
       bi-components render --stdin

Renders the outputs a document declares (<output-email>, <output-teams>, <output-slack>, <output-google-chat>,
<output-xlsx>, <output-png>) from the answers of its queries. It sends nothing: the host delivers.

1. "plan" prints the queries of the outputs, with the filters frozen at their defaults, as JSON.
2. The host runs plan.queries with its own engine and credentials, and writes the answers file
   ({ "contract": 2, "computed_at", "as_of", "answers": { key: { "columns", "rows", "meta" } }, "errors": { key: { "message" } } }).
   A file of another contract, or of none, is refused: write it with the version of BI Components that renders it.
   When plan.complete is false, a <script type="dashboard"> asks more: run "plan" again with --answers and the file
   so far, and add the answers of the queries it gives, until it is true.
3. Without "plan", the outputs are written: email.eml, email.html, teams.json, teams.message.json, slack.json,
   google_chat.json, <file-name>.xlsx, <file-name>.png, report.json.

Options:
  --today YYYY-MM-DD     The day the periods are computed from (plan: today in --timezone; render: as_of of the answers)
  --timezone zone        IANA time zone of "today" and of "Data at" (UTC)
  --output id|kind       Only this output (repeat it); all of them by default
  --answers file.json    The answers of the plan (plan: those known so far, for the queries still missing)
  --link https://...     The address of "Open the dashboard" (wins over the link attribute)
  --link-host host       Links only to this host (repeat it)
  --allow-errors         Render an output whose queries failed, with "Not available" in their place
  --out dir              Where to write the files (.)
  --json                 Print { ok, report, files } as JSON (files base64-encoded) instead of writing files
  --stdin                Read one request { "command": "plan" | "render", "html", "answers", "options" } on stdin
  --components file.mjs  Components defined outside the library (BIComponents.define), as for validate: their
                         queries, verdicts and drawings (an image of their option or svg). Repeat it for several.
  --bundle file.json     The manifest of a bundle of your own (bi-components bundle): a component of the library it
                         does not hold is not drawn. Its own are written as their manifest says; an image of
                         one (email, PNG) needs the module that draws it, with --components.

Exit code: 0, 1 when an asked output has an error, 2 for a wrong usage.
`;

function readText(file) {
  try {
    return readFileSync(file === '-' ? 0 : file, 'utf8');
  }
  catch (error) {
    throw new UsageError(`Cannot read ${file === '-' ? 'the standard input' : file}: ${error.message}`);
  }
}

function readAnswers(file) {
  try {
    return JSON.parse(readText(file));
  }
  catch (error) {
    throw error instanceof UsageError ? error : new UsageError(`${file} is not JSON: ${error.message}`);
  }
}

// --bundle file.json: the manifest of a bundle of your own, checked (src/bundle.js)
function readBundleFile(file) {
  if (!file) {
    return undefined;
  }
  try {
    return readBundle(JSON.parse(readText(file)));
  }
  catch (error) {
    throw new UsageError(`--bundle ${file}: ${error.message}`);
  }
}

function parse(args) {
  const options = { outputs: [], linkHosts: [], components: [] };
  const rest = [];
  const value = (index, name) => {
    if (index + 1 >= args.length || args[index + 1].startsWith('--')) {
      throw new UsageError(`${name} needs a value`);
    }
    return args[index + 1];
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (['--today', '--timezone', '--answers', '--link', '--out'].includes(arg)) {
      options[arg.slice(2)] = value(index, arg);
      index += 1;
    }
    else if (arg === '--output') {
      options.outputs.push(value(index, arg));
      index += 1;
    }
    else if (arg === '--components') {
      options.components.push(value(index, arg));
      index += 1;
    }
    else if (arg === '--bundle') {
      options.bundle = value(index, arg);
      index += 1;
    }
    else if (arg === '--link-host') {
      options.linkHosts.push(value(index, arg));
      index += 1;
    }
    else if (['--allow-errors', '--json', '--stdin'].includes(arg)) {
      options[arg.slice(2).replace('-e', 'E')] = true;
    }
    else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    }
    else {
      rest.push(arg);
    }
  }
  return { options, rest };
}

export async function renderCommand(args) {
  const { options, rest } = parse(args);
  await loadComponents(options.components, UsageError);
  if (options.stdin) {
    let request;
    try {
      request = JSON.parse(readText('-'));
    }
    catch (error) {
      throw new UsageError(error instanceof UsageError ? error.message : `The request on stdin is not JSON: ${error.message}`);
    }
    const result = await handleRequest(request);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.usage ? 2 : result.ok ? 0 : 1;
  }
  const planning = rest[0] === 'plan';
  const files = planning ? rest.slice(1) : rest;
  if (files.length !== 1) {
    throw new UsageError(files.length ? 'One document at a time' : 'Which document? A file, or - for the standard input');
  }
  const html = readText(files[0]);
  const common = { today: options.today, timezone: options.timezone, outputs: options.outputs.length ? options.outputs : undefined, bundle: readBundleFile(options.bundle) };
  if (options.today && !/^\d{4}-\d{2}-\d{2}$/.test(options.today)) {
    throw new UsageError(`--today is a day, YYYY-MM-DD: got "${options.today}"`);
  }
  let result;
  try {
    if (planning) {
      process.stdout.write(`${JSON.stringify(await planOutputs(html, { ...common, answers: options.answers ? readAnswers(options.answers) : null }), null, 2)}\n`);
      return 0;
    }
    if (!options.answers) {
      throw new UsageError('--answers answers.json: the answers of the plan (bi-components render plan)');
    }
    const answers = readAnswers(options.answers);
    const renderOptions = { ...common, link: options.link, linkHosts: options.linkHosts.length ? options.linkHosts : null, allowErrors: options.allowErrors };
    if (options.json) {
      const out = await handleRequest({ command: 'render', html, answers, options: renderOptions });
      process.stdout.write(`${JSON.stringify(out)}\n`);
      return out.usage ? 2 : out.ok ? 0 : 1;
    }
    result = await renderOutputs(html, answers, renderOptions);
  }
  catch (error) {
    if (error instanceof UsageError || /^(today is|The document has no output|answers file: )|^No image for <[^>]+>: the module that draws it is not loaded/.test(error.message)) {
      throw new UsageError(error.message);
    }
    if (error.name === 'DashboardScriptError') {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
  const dir = options.out || '.';
  for (const file of result.files) {
    const target = path.join(dir, file.name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.bytes);
  }
  for (const output of result.report.outputs) {
    const counts = ['error', 'warning'].map((level) => output.messages.filter((one) => one.level === level).length);
    console.error(`${output.name}: ${output.ok ? `${output.files.length} file${output.files.length === 1 ? '' : 's'}` : 'not rendered'}, ${counts[0]} error${counts[0] === 1 ? '' : 's'}, ${counts[1]} warning${counts[1] === 1 ? '' : 's'}`);
    for (const one of output.messages) {
      console.error(`  ${one.level}${one.line ? ` line ${one.line}` : ''} ${one.code}: ${one.message}`);
    }
  }
  return result.ok ? 0 : 1;
}

// Run the command and exit: once stdout is written out (a pipe may still hold the result), at once after that,
// since nothing of a render (WebAssembly, ECharts) may keep the process alive. A wrong usage prints the usage.
export async function runRender(args) {
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  let code;
  try {
    code = await renderCommand(args);
  }
  catch (error) {
    if (!(error instanceof UsageError)) {
      throw error;
    }
    process.stderr.write(`${error.message}\n\n${USAGE}`);
    code = 2;
  }
  await new Promise((resolve) => process.stdout.write('', resolve));
  process.exit(code);
}
