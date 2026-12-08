// The tool show_dashboard, without CopilotKit: its description, the instructions of the agent, and the check of
// what the model wrote. app/page.tsx registers it as a frontend tool; app/api/copilotkit gives the instructions to
// the agent. The tests of the repository call them directly (tests/bridges_examples.test.mjs), without a model.
//
// The dashboard is the HTML of the tags, as the reference describes it. The handler of the tool checks it and
// answers the model with its errors, or with "shown"; the page then draws it with embedDashboard.
import measuresFile from '../../data/measures.json' with { type: 'json' };
import { componentsReference } from '../../../../src/manifest.js';
import { validateDashboard } from '../../../../src/validate.js';
import { measuresCapabilities, measuresText } from '../../../../src/measures.js';

export const MEASURES = { ...measuresFile, table: 'orders' };
// What the engine accepts (named measures only), as it would answer { "mode": "capabilities" }
const capabilities = measuresCapabilities(MEASURES);

export const DASHBOARD_TOOL = {
  name: 'show_dashboard',
  description: 'Shows a live, cross-filtering dashboard in the chat. html: BI Components tags, as the instructions describe them. The dashboard queries the data itself: never put figures in it. When it answers with errors, fix them and call it again.',
};

export const INSTRUCTIONS = [
  'You answer questions about the orders of an online shop with dashboards. To show one, call show_dashboard with',
  'the HTML of BI Components tags (no <html>, <head> or <body>), in reading order, with no CSS: the frame lays them',
  'out. <div class="bic-row"> puts its children side by side; <tab-group> holds <section>s, one tab each. Never write',
  'table="...": the measures and dimensions are the names below, and nothing else.',
  '',
  componentsReference(undefined, { capabilities, setup: 'sandbox' }),
  '## The data',
  '',
  measuresText(MEASURES),
].join('\n');

// The handler of the tool: "shown", or the errors for the model. Its answer is what the model reads.
export function checkDashboard({ html } = {}) {
  if (typeof html !== 'string' || !html.trim() || html.length > 200000) {
    return { shown: false, text: 'html must be the HTML of a dashboard, of at most 200,000 characters.' };
  }
  const { errors, warnings } = validateDashboard(html, { setup: 'sandbox', capabilities });
  // A model has no elements or attributes of its own: for it, these warnings are mistakes too
  const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute', 'external-resource', 'no-component'].includes(warning.code))];
  if (problems.length) {
    return { shown: false, text: `The dashboard was not shown. Fix these errors and call show_dashboard again:\n${problems.map((problem) => `line ${problem.line}: ${problem.message}`).join('\n')}` };
  }
  return { shown: true, text: 'The dashboard is shown under your message. Say in one sentence what it shows.' };
}
