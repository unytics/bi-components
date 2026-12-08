// The three tools of the MCP App and its resource, without the MCP SDK nor DuckDB: server.mjs gives them a
// database (`run`) and registers them. The tests of the repository call these functions directly
// (tests/mcp_example.test.mjs).
//
// The server is the guard. The interface runs in the frame of the client, in the user's browser: whatever it
// sends, a query outside the tables, the columns or the rights of the user is refused here.

import { sanitizeSpec, restrictFilters } from '../../../src/connectors/host-bridge.js';
import { compileSQL, validateTableSpec, applicableFilters } from '../../../src/connectors/sql_compiler.js';
import { validateDashboard } from '../../../src/validate.js';
import { componentsReference } from '../../../src/manifest.js';
import { mcpAppResource } from '../../../src/mcp_app.js';

export const RESOURCE_URI = 'ui://bi-components/dashboard.html';
const MAX_QUERIES = 100;
const MAX_ROWS = 10000;
const MAX_HTML = 200000;

// What every dashboard gets: the daisyUI and Tailwind of the playground, so that a dashboard written for one
// works in the other. Their origin goes in the policy of the interface.
export const DASHBOARD_RESOURCES = [
  'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css',
  'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js',
];
// The layout of the playground (docs/examples/playground/core/dashboard.css): what a dashboard writes at the
// top level is stacked, with a gap. The background stays the one of the conversation.
export const DASHBOARD_CSS = 'body { display: flex; flex-direction: column; gap: 1rem; padding: 1rem; }';

const RULES = `## Where the dashboard runs

The dashboard is shown in the conversation, in a sandboxed frame with no network. Write an HTML fragment
(no <html>, <head> or <body>) and give it to the tool show_dashboard. The server checks it: when it answers
with errors, fix them and call show_dashboard again.

- Every component has table="..." and SQL expressions on the columns of that table, as listed below.
- No where attribute, no <source-table>, no external script, style, image or font.
- Never write CSS: use the classes of Tailwind 4 (layout, spacing, text) and of daisyUI 5 (card, stats, badge).
  Colors by their daisyUI names only (bg-base-100, text-base-content/70, text-primary).
- Clicking a bar, a point or a row filters the other components. After a click, the conversation is told
  what the viewer selected and sees.`;

// tables: { name: [columns] }; dateColumns: { name: column }; rights: { dimension: [allowed values] } of the
// user of the session; run(sql): rows; script: the address of bi-components-host.js the interface loads;
// domain: the origin of your app, which ChatGPT asks for.
export function createTools({ tables, dateColumns = {}, rights = {}, run, script, domain, resources = DASHBOARD_RESOURCES, css = DASHBOARD_CSS }) {
  const text = (value) => ({ type: 'text', text: value });

  // For the model: how to write a dashboard, and on what
  function reference() {
    const columns = Object.entries(tables).map(([table, names]) => `- ${table}: ${names.join(', ')}${dateColumns[table] ? ` (the period of the page applies to ${dateColumns[table]})` : ''}`);
    const scope = Object.entries(rights).map(([dimension, values]) => `- ${dimension}: ${[].concat(values).join(', ')}`);
    return {
      content: [text([
        componentsReference(),
        RULES,
        '',
        '## Tables',
        '',
        ...columns,
        ...(scope.length ? ['', 'The user only sees these values (any other is filtered out):', ...scope] : []),
      ].join('\n'))],
    };
  }

  // For the model: the dashboard is shown only when it passes the validator. Its errors go back to the model.
  function showDashboard({ html, title } = {}) {
    if (typeof html !== 'string' || !html.trim() || html.length > MAX_HTML) {
      return { isError: true, content: [text(`html must be the HTML of a dashboard, of at most ${MAX_HTML} characters.`)] };
    }
    const { errors, warnings } = validateDashboard(html, { setup: 'sandbox', tables });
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

  // One query: the same checks as embedDashboard, then the tables, then the rights of the user
  async function answer(raw) {
    const spec = sanitizeSpec(raw, { maxLimit: MAX_ROWS });
    if (spec.mode !== 'table') {
      throw new Error('Only queries with table="..." are answered here');
    }
    validateTableSpec(spec, tables);
    const filters = restrictFilters(applicableFilters(spec.filters, tables[spec.table]), rights);
    const sql = compileSQL({ ...spec, filters, limit: spec.limit || MAX_ROWS }, { tables, dateColumns });
    return { rows: await run(sql), meta: {} };
  }

  // For the interface only (visibility "app"): the queries of a render, each answered or refused on its own
  async function runQueries({ queries } = {}) {
    if (!queries || typeof queries !== 'object' || Array.isArray(queries) || Object.keys(queries).length > MAX_QUERIES) {
      return { isError: true, content: [text(`queries must be an object of at most ${MAX_QUERIES} queries`)] };
    }
    const answers = {};
    await Promise.all(Object.entries(queries).map(async ([id, spec]) => {
      try {
        answers[id] = await answer(spec);
      }
      catch (error) {
        answers[id] = { error: String(error?.message || error).slice(0, 500) };
      }
    }));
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
