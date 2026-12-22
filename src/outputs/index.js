// bi-components/render: the outputs of a document, on a server (Node 18+). Not in dist/bi-components.js.
//
//   import { planOutputs, renderOutputs } from 'bi-components/render';
//   const plan = await planOutputs(html, { today: '2026-12-14', timezone: 'Europe/Paris' });
//   // ... the host runs plan.queries with its own credentials, and writes the answers file
//   const { ok, files, report } = await renderOutputs(html, answers, { link: 'https://...' });
//
// handleRequest is the JSON protocol of `bi-components render --stdin` and of the executable of the Python package:
// one request in, one result out, files base64-encoded.
import { planOutputs as plan } from './plan.js';
import { renderOutputs as render } from './render.js';
import { checkOutputs as check } from './check.js';
import { parseTree } from './tree.js';
import { base64 } from './mime.js';
import { definedBy } from './scope.js';
import { readBundle } from '../bundle.js';
import { validateDashboard } from '../validate.js';
import { runDashboardScript } from './dashboard_script_node.js';

// On a server, the components a document defines in its own <script> are read without running it: the outputs draw
// a table of their data (src/outputs/kinds.js). `bundle`: the manifest of a bundle of your own (bi-components
// bundle), checked
const scoped = (options = {}) => {
  const bundle = options.bundle === undefined || options.bundle === null || Array.isArray(options.bundle.absent) ? options.bundle ?? null : readBundle(options.bundle);
  return { ...options, bundle, defined: definedBy(bundle) };
};
// The page the dashboard script leaves is checked as a page of the author is (its outputs: by the render, check.js)
const errorsOf = (html) => validateDashboard(html, { scripted: true }).errors.filter((error) => !error.code.startsWith('output-')).map((error) => error.message);
const served = (options) => ({ runScript: runDashboardScript, validate: errorsOf, ...scoped(options) });
export const planOutputs = (html, options) => plan(html, served(options));
export const renderOutputs = (html, answers, options) => render(html, answers, served(options));
export const checkOutputs = (root, options) => check(root, scoped(options));
export { parseTree };
export { checkAnswersFile } from './answers_file.js';
export { toEml } from './mime.js';
export { KINDS, LIMITS, DEFAULT_ROWS, verdictTable } from './kinds.js';
export { queryKey, canonicalJson } from './key.js';

export const PROTOCOL_VERSION = 1;

// Uint8Array -> base64 text, everywhere in a value
function plain(value) {
  if (value instanceof Uint8Array) {
    return base64(value);
  }
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}

// { command: "plan" | "render", html, answers?, options? } -> { ok, ... }; never throws: an error is a result
export async function handleRequest(request) {
  try {
    if (!request || typeof request !== 'object' || typeof request.html !== 'string') {
      return { ok: false, usage: true, error: 'The request is { "command": "plan" | "render", "html": "...", "answers": {...}, "options": {...} }' };
    }
    const options = request.options || {};
    if (request.command === 'plan') {
      return { ok: true, plan: await planOutputs(request.html, { ...options, answers: request.answers }) };
    }
    if (request.command === 'render') {
      const { ok, files, report, results } = await renderOutputs(request.html, request.answers, options);
      return { ok, report, files: files.map(({ name, type, bytes }) => ({ name, type, data: base64(bytes) })), results: plain(results) };
    }
    return { ok: false, usage: true, error: `Unknown command "${request.command}": plan or render` };
  }
  catch (error) {
    return { ok: false, usage: /^(today is|The document has no output|answers file: )/.test(error.message), error: error.message };
  }
}
