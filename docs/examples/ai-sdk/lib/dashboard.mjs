// The tool showDashboard, without the AI SDK: its description, its input (the JSON form of the tags), the
// instructions of the model, and the check of what the model wrote. app/api/chat/route.ts gives them to the AI SDK;
// the tests of the repository call them directly (tests/bridges_examples.test.mjs), without a model.
//
// The dashboard is in the input of the tool, as JSON: { "tag": "bar-chart", "measure": "revenue", "by": "country" }.
// The tool checks it and answers the model with its errors, or with "shown". The page draws the input of a call
// whose output says "shown", with embedDashboard.
import measuresFile from '../../data/measures.json' with { type: 'json' };
import { componentsReference } from '../../../../src/manifest.js';
import { dashboardJsonSchema, validateDashboardJson } from '../../../../src/dashboard_json.js';
import { measuresCapabilities, measuresText } from '../../../../src/measures.js';

export const MEASURES = { ...measuresFile, table: 'orders' };
// What the engine accepts (named measures only), as it would answer { "mode": "capabilities" }
const capabilities = measuresCapabilities(MEASURES);

// Without the descriptions of the attributes: the model reads them once, in the instructions
const { $defs, properties } = dashboardJsonSchema({ descriptions: false });

export const DASHBOARD_TOOL = {
  description: 'Shows a live, cross-filtering dashboard under your answer. The dashboard queries the data itself: never put figures in it. When it answers with errors, fix them and call it again.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'A short title' },
      dashboard: properties.dashboard,
    },
    required: ['dashboard'],
    additionalProperties: false,
    $defs,
  },
};

export const INSTRUCTIONS = [
  'You answer questions about the orders of an online shop with dashboards. To show one, call showDashboard.',
  '',
  'A dashboard is a list of BI Components tags written as JSON, one object per tag: <bar-chart measure="revenue" by="country"></bar-chart>',
  'is { "tag": "bar-chart", "measure": "revenue", "by": "country" }. An attribute written without a value is true. The',
  'frame lays the tags out in order; put components side by side with { "tag": "div", "class": "bic-row", "children": [...] }.',
  'Never write table="...": the measures and dimensions are the names below, and nothing else.',
  '',
  componentsReference(undefined, { capabilities, setup: 'sandbox' }),
  '## The data',
  '',
  measuresText(MEASURES),
].join('\n');

// execute of the tool: { shown: true, components } when the dashboard passes the validator, otherwise
// { shown: false, errors } for the model, each error with the path of its node
export function showDashboard({ dashboard, title } = {}) {
  const { ok, errors, warnings } = validateDashboardJson({ dashboard }, { setup: 'sandbox', capabilities });
  // A model has no elements or attributes of its own: for it, these warnings are mistakes too
  const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute', 'external-resource', 'no-component'].includes(warning.code))];
  if (!ok || problems.length) {
    return { shown: false, errors: problems.map((problem) => `${problem.path}: ${problem.message}`) };
  }
  const components = JSON.stringify(dashboard).match(/"tag":"(score-card|[a-z]+-chart|data-table|value-filter|option-filter|period-filter|inline-value)"/g)?.length || 0;
  return { shown: true, title: typeof title === 'string' ? title.slice(0, 200) : undefined, components };
}
