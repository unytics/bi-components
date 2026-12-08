// An MCP server whose answers are dashboards, without the MCP SDK: the tools, their resource, and the JSON-RPC of
// the protocol. `npx bi-components mcp` (bin/mcp.mjs) runs it on stdio or HTTP, in front of any engine that follows
// the contract; docs/examples/mcp-app/ uses the tools with the official SDK.
//
//   const tools = createDashboardTools({ capabilities, answer, script });   // the engine: what it accepts, answer(spec)
//   const server = createMcpHandler(tools);
//   const response = await server.handle(message);                          // a JSON-RPC message -> its answer, or null
//
// Three tools: bi_components_reference and show_dashboard for the model, run_queries for the interface only
// (`visibility: ["app"]`), and the resource of the interface, ui://bi-components/dashboard.html (src/mcp_app.js).
//
// The server is the guard. The interface runs in the frame of the client, in the user's browser: whatever it sends,
// each query passes sanitizeSpec here, then the engine decides. Pure: no DOM, no Node API. It runs in Node.
import { sanitizeSpec, restrictFilters } from './connectors/host-bridge.js';
import { compileSQL, validateTableSpec, applicableFilters } from './connectors/sql_compiler.js';
import { validateDashboard } from './validate.js';
import { componentsReference } from './manifest.js';
import { measuresText } from './measures.js';
import { COMPARISONS } from './query_spec.js';
import { mcpAppResource } from './mcp_app.js';

export const RESOURCE_URI = 'ui://bi-components/dashboard.html';
export const MAX_QUERIES = 100;
export const MAX_ROWS = 10000;
const MAX_HTML = 200000;
// The versions of the protocol this server speaks, the latest first
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

// What every dashboard gets: the daisyUI and Tailwind of the playground, so that a dashboard written for one works
// in the other. Their origin goes in the policy of the interface.
export const DASHBOARD_RESOURCES = [
  'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css',
  'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js',
];
// The layout of the playground (docs/examples/playground/core/dashboard.css): what a dashboard writes at the top
// level is stacked, with a gap. The background stays the one of the conversation.
export const DASHBOARD_CSS = 'body { display: flex; flex-direction: column; gap: 1rem; padding: 1rem; }';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The rules of the frame, and of the queries the engine accepts
function rules(modes) {
  const lines = [
    '## Where the dashboard runs',
    '',
    'The dashboard is shown in the conversation, in a sandboxed frame with no network. Write an HTML fragment',
    '(no <html>, <head> or <body>) and give it to the tool show_dashboard. The server checks it: when it answers',
    'with errors, fix them and call show_dashboard again.',
    '',
  ];
  if (!modes.includes('semantic')) {
    lines.push('- Every component has table="...", and measure and by are SQL expressions on the columns of that table, as listed below.');
  }
  else if (!modes.includes('table')) {
    lines.push('- No table attribute: measure, by and dimension are the names listed below, and nothing else.');
  }
  else {
    lines.push(
      '- Without table="...", measure, by and dimension are the names listed below, and nothing else.',
      '- With table="...", measure and by are SQL expressions on the columns of that table, as listed below.',
    );
  }
  lines.push(
    '- No where attribute, no <source-table>, no external script, style, image or font.',
    '- Never write CSS: use the classes of Tailwind 4 (layout, spacing, text) and of daisyUI 5 (card, stats, badge).',
    '  Colors by their daisyUI names only (bg-base-100, text-base-content/70, text-primary).',
    '- Clicking a bar, a point or a row filters the other components. After a click, the conversation is told',
    '  what the viewer selected and sees.',
  );
  return lines.join('\n');
}

// What the engine accepts, for the model: its names, its tables, its comparisons
function engineText(capabilities, dateColumns) {
  const sections = [];
  const { dictionary, tables, comparisons, params } = capabilities || {};
  if (isObject(dictionary) && (dictionary.measures?.length || dictionary.dimensions?.length)) {
    sections.push('## Measures and dimensions', '', measuresText({ measures: dictionary.measures || [], dimensions: dictionary.dimensions || [], params }));
  }
  else if (isObject(params) && Object.keys(params).length) {
    sections.push('## Params', '', measuresText({ measures: [], params }));
  }
  if (isObject(tables) && Object.keys(tables).length) {
    sections.push('## Tables', '', ...Object.entries(tables).map(([table, columns]) => `- ${table}: ${columns.join(', ')}${dateColumns[table] ? ` (the period of the page applies to ${dateColumns[table]})` : ''}`));
  }
  if (Array.isArray(comparisons)) {
    // The words of compare="..." for the comparisons of the contract; the others are options of the page
    const words = Object.fromEntries(Object.entries(COMPARISONS).map(([word, name]) => [name, word]));
    const items = comparisons.map((item) => (typeof item === 'string' ? { name: item } : item));
    const labelled = (text, item) => (item.label ? `${text} (${item.label})` : text);
    const known = items.filter((item) => words[item.name]).map((item) => labelled(`compare="${words[item.name]}"`, item));
    const own = items.filter((item) => !words[item.name]).map((item) => labelled(item.name, item));
    sections.push('', known.length ? `Comparisons: ${known.join(', ')}.` : 'The engine knows no comparison: no compare attribute.');
    if (own.length) {
      sections.push(`Comparisons of the engine, as values of the option period_comparison_method of an <option-filter>: ${own.join(', ')}.`);
    }
  }
  return sections.join('\n');
}

// The tools, on an engine:
// - capabilities: what the engine answered to { mode: "capabilities" } (src/capabilities.js), or null when it does
//   not answer it. The model reads its names and tables; show_dashboard checks the dashboard against it.
// - answer(spec): the answer of the engine to one query, checked by sanitizeSpec: { rows, meta }. Throws to refuse.
//   Or answerAll({ id: spec }): { id: answer | { error } }, for an engine that takes a batch.
// - dateColumns: { table: column }, for the validator and the model, in table mode
// - context: a text added to the reference (the scope of the user, say)
// - script, resources, css, domain: the resource of the interface (mcpAppResource of src/mcp_app.js)
export function createDashboardTools({ capabilities = null, answer, answerAll, dateColumns = {}, context = '', script, resources = DASHBOARD_RESOURCES, css = DASHBOARD_CSS, domain, maxRows = MAX_ROWS }) {
  if (typeof answer !== 'function' && typeof answerAll !== 'function') {
    throw new TypeError('createDashboardTools needs answer(spec) or answerAll(queries)');
  }
  const modes = capabilities?.modes || ['semantic', 'table'];
  const text = (value) => ({ type: 'text', text: value });

  // For the model: how to write a dashboard, and on what
  function reference() {
    return { content: [text([componentsReference(undefined, { capabilities, setup: 'sandbox' }), rules(modes), '', engineText(capabilities, dateColumns), context].filter((part, index) => index < 3 || part).join('\n').trimEnd())] };
  }

  // For the model: the dashboard is shown only when it passes the validator. Its errors go back to the model.
  function showDashboard({ html, title } = {}) {
    if (typeof html !== 'string' || !html.trim() || html.length > MAX_HTML) {
      return { isError: true, content: [text(`html must be the HTML of a dashboard, of at most ${MAX_HTML} characters.`)] };
    }
    const { errors, warnings } = validateDashboard(html, { setup: 'sandbox', capabilities, dateColumns });
    // A model has no elements or attributes of its own: for it, these warnings are mistakes too
    const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute', 'external-resource', 'no-component'].includes(warning.code))];
    if (problems.length) {
      return {
        isError: true,
        content: [text(`The dashboard was not shown. Fix these errors and call show_dashboard again:\n${problems.map((problem) => `line ${problem.line}: ${problem.message}`).join('\n')}`)],
      };
    }
    const components = (html.match(/<(score-card|[a-z]+-chart|data-table|value-filter|option-filter|period-filter|inline-value)\b/g) || []).length;
    return {
      content: [text(`Dashboard${title ? ` "${String(title).slice(0, 200)}"` : ''} shown: ${components} component${components === 1 ? '' : 's'}.`)],
      // For the interface only: the model does not see it again
      structuredContent: { html },
    };
  }

  // The checks of the sandbox on each query, then the engine
  const refusal = (error) => ({ error: String(error?.message || error).slice(0, 500) });
  async function answerQueries(queries) {
    const checked = {};
    const answers = {};
    for (const [id, raw] of Object.entries(queries)) {
      try {
        checked[id] = sanitizeSpec(raw, { maxLimit: maxRows });
      }
      catch (error) {
        answers[id] = refusal(error);
      }
    }
    if (answerAll && Object.keys(checked).length) {
      let given;
      try {
        given = await answerAll(checked);
      }
      catch (error) {
        given = Object.fromEntries(Object.keys(checked).map((id) => [id, refusal(error)]));
      }
      for (const id of Object.keys(checked)) {
        answers[id] = isObject(given?.[id]) ? given[id] : { error: 'The engine gave no answer to this query' };
      }
    }
    else {
      await Promise.all(Object.entries(checked).map(async ([id, spec]) => {
        try {
          answers[id] = await answer(spec);
        }
        catch (error) {
          answers[id] = refusal(error);
        }
      }));
    }
    return answers;
  }

  // For the interface only (visibility "app"): the queries of a render, each answered or refused on its own
  async function runQueries({ queries } = {}) {
    if (!isObject(queries) || Object.keys(queries).length > MAX_QUERIES) {
      return { isError: true, content: [text(`queries must be an object of at most ${MAX_QUERIES} queries`)] };
    }
    const answers = await answerQueries(queries);
    const refused = Object.values(answers).filter((value) => value.error).length;
    return {
      content: [text(`${Object.keys(answers).length - refused} queries answered, ${refused} refused.`)],
      structuredContent: { answers },
    };
  }

  // The interface, as an entry of `resources/read`
  const resource = () => mcpAppResource({ uri: RESOURCE_URI, script, resources, css, domain });

  return { reference, showDashboard, runQueries, resource };
}

// answer(spec) for queries in table mode on tables of your own, as the sandbox setup answers them: the tables and
// columns only, the rights of the user (restrictFilters), then compileSQL for DuckDB. run(sql) returns the rows.
export function tableAnswer({ tables, dateColumns = {}, rights = {}, run, maxRows = MAX_ROWS }) {
  return async (spec) => {
    if (spec.mode !== 'table') {
      throw new Error('Only queries with table="..." are answered here');
    }
    validateTableSpec(spec, tables);
    const filters = restrictFilters(applicableFilters(spec.filters, tables[spec.table]), rights);
    const sql = compileSQL({ ...spec, filters, limit: spec.limit || maxRows }, { tables, dateColumns });
    return { rows: await run(sql), meta: {} };
  };
}


// ---------------------------------------------------------------------------
// The protocol: JSON-RPC 2.0, the methods a client calls
// ---------------------------------------------------------------------------

// The tools as tools/list gives them: inputSchema is a JSON Schema
export const TOOLS = [
  {
    name: 'bi_components_reference',
    title: 'How to write a dashboard',
    description: 'Read this before show_dashboard: the tags and attributes of BI Components, the measures, tables and columns you may use, and the rules of the frame.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'show_dashboard',
    title: 'Show a dashboard',
    description: 'Shows a live, cross-filtering dashboard in the conversation. html: a fragment of BI Components HTML (call bi_components_reference first). When it answers with errors, fix them and call it again.',
    inputSchema: {
      type: 'object',
      properties: { html: { type: 'string', description: 'The HTML of the dashboard' }, title: { type: 'string', description: 'A short title' } },
      required: ['html'],
    },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE_URI, visibility: ['model', 'app'] } },
  },
  {
    name: 'run_queries',
    title: 'Run the queries of a dashboard',
    description: 'Used by the dashboard itself, not by the model.',
    inputSchema: {
      type: 'object',
      properties: { queries: { type: 'object', description: '{ id: query }', additionalProperties: true } },
      required: ['queries'],
    },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE_URI, visibility: ['app'] } },
  },
];

const INSTRUCTIONS = 'To answer with figures, call bi_components_reference once, then show_dashboard with the HTML of a dashboard. The dashboard is drawn in the conversation and queries the data itself.';

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// handle(message): the answer to a JSON-RPC message, or null for a notification (or an answer of the client).
// A list of messages (a batch, before the protocol of 2025-06-18) gets a list of answers.
export function createMcpHandler(tools, { name = 'bi-components', version = '0.0.0', instructions = INSTRUCTIONS } = {}) {
  const { mimeType, _meta } = tools.resource();
  const calls = {
    bi_components_reference: () => tools.reference(),
    show_dashboard: (args) => tools.showDashboard(args),
    run_queries: (args) => tools.runQueries(args),
  };

  const methods = {
    initialize: (params) => ({
      protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      serverInfo: { name, title: 'BI Components dashboards', version },
      instructions,
    }),
    ping: () => ({}),
    'tools/list': () => ({ tools: TOOLS }),
    'tools/call': async (params) => {
      const call = calls[params?.name];
      if (!call) {
        throw new RpcError(-32602, `Unknown tool: ${String(params?.name).slice(0, 100)}`);
      }
      try {
        return await call(isObject(params.arguments) ? params.arguments : {});
      }
      catch (error) {
        return { isError: true, content: [{ type: 'text', text: String(error?.message || error).slice(0, 500) }] };
      }
    },
    // The policy of the interface is given twice: in the list, for a client that reviews it when it connects, and
    // with the content, which wins
    'resources/list': () => ({ resources: [{ uri: RESOURCE_URI, name: 'dashboard', title: 'Dashboard', mimeType, _meta }] }),
    'resources/templates/list': () => ({ resourceTemplates: [] }),
    'resources/read': (params) => {
      if (params?.uri !== RESOURCE_URI) {
        throw new RpcError(-32002, `Resource not found: ${String(params?.uri).slice(0, 100)}`);
      }
      return { contents: [tools.resource()] };
    },
  };

  async function one(message) {
    if (!isObject(message) || message.jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request: a JSON-RPC 2.0 message' } };
    }
    const isRequest = typeof message.method === 'string' && 'id' in message;
    if (!isRequest) {
      return null;  // a notification (notifications/initialized, cancelled), or an answer: nothing to say
    }
    const method = Object.hasOwn(methods, message.method) ? methods[message.method] : null;
    try {
      if (!method) {
        throw new RpcError(-32601, `Method not found: ${message.method.slice(0, 100)}`);
      }
      return { jsonrpc: '2.0', id: message.id, result: await method(message.params) };
    }
    catch (error) {
      return { jsonrpc: '2.0', id: message.id, error: { code: error instanceof RpcError ? error.code : -32603, message: String(error?.message || error).slice(0, 500) } };
    }
  }

  return {
    async handle(message) {
      if (Array.isArray(message)) {
        const answers = (await Promise.all(message.map(one))).filter(Boolean);
        return answers.length ? answers : null;
      }
      return one(message);
    },
  };
}
