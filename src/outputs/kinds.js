// The outputs of a document, as data: the six tags, what each channel does with each component (the table of
// docs/reference/outputs.md, which tests/outputs.test.mjs compares with this one), the limits of each channel.
// Pure module: browser, Node; python/src/bi_components/outputs/ reads the same verdicts from the manifest of dist/.
//
// Each data component brings its verdicts, its shape and its block in its definition (src/registry.js,
// src/definitions/): nothing here names a tag of the library but the layout tags, so that a component cannot be
// forgotten by the outputs.
import { definitionOf, definitions } from '../registry.js';
import { KINDS, channelVerdicts, problemsOf, verdictsOf } from '../verdicts.js';
import '../definitions/index.js';

export const OUTPUT_TAGS = Object.freeze({
  'output-email': 'email',
  'output-teams': 'teams',
  'output-slack': 'slack',
  'output-google-chat': 'google_chat',
  'output-xlsx': 'xlsx',
  'output-png': 'png',
});
// The order of the tab bar, and of the reports
export { KINDS };
export const FILE_KINDS = ['xlsx', 'png'];
export const ONE_PER_DOCUMENT = ['email', 'teams', 'slack', 'google_chat'];
export const KIND_LABELS = Object.freeze({ dashboard: 'Dashboard', email: 'Email', teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat', xlsx: 'Excel', png: 'PNG' });
// The words of `for`: the kinds, and the live page
export const FOR_WORDS = ['dashboard', ...KINDS];

// Rows of each <data-table> per output, unless max-rows says otherwise (capped by the channel)
export const DEFAULT_ROWS = Object.freeze({ email: 25, teams: 10, slack: 20, google_chat: 10 });
export const CHANNEL_ROWS = Object.freeze({ email: 500, teams: 50, slack: 100, google_chat: 50 });

export const LIMITS = Object.freeze({
  emailHtmlWarning: 90 * 1024,
  emailHtml: 100 * 1024,
  attachments: 10 * 1024 * 1024,
  teamsCard: 28 * 1024,
  teamsComponents: 6,
  teamsColumns: 6,
  slackBlocks: 50,
  slackCharts: 2,
  slackSeries: 12,
  slackPoints: 20,
  slackLabel: 20,
  slackTitle: 50,
  slackTableRows: 100,
  slackTableColumns: 20,
  slackTableCharacters: 10000,
  slackText: 3000,
  slackFields: 10,
  googleChatBytes: 32000,
  googleChatWidgets: 100,
  googleChatGridColumns: 3,
  googleChatBars: 10,
  pngMinWidth: 300,
  pngMaxWidth: 2000,
  graphAttachment: 3 * 1024 * 1024,
});

// What is not content: output tags, sources, scripts, the state in the address
export function isContent(node) {
  const tag = node.tag;
  return tag !== '#text' && tag !== '#root' && !Object.hasOwn(OUTPUT_TAGS, tag) && !tag.startsWith('source-')
    && !['script', 'style', 'template', 'url-state', 'head', 'meta', 'link', 'title', 'noscript', 'example-bar'].includes(tag);
}

export const FILTER_TAGS = ['period-filter', 'value-filter', 'option-filter'];
const DATA_KINDS = ['chart', 'value', 'table', 'explore'];
// The kind of a data component: its definition says it (src/registry.js)
const kindOf = (tag) => definitionOf(tag)?.manifest.kind ?? null;
// The charts: every tag of kind chart
export const isChart = (tag) => kindOf(tag) === 'chart';
// The components that ask the engine: charts, key figures, tables, explorations
export const isData = (tag) => DATA_KINDS.includes(kindOf(tag));
// The block of a component in the outputs: outputs.block of its definition (a function, or 'kpi', 'value', 'table'),
// else 'kpi' for a key figure, else null (a chart of its option, or a table of its answer)
export function blockOf(tag) {
  const definition = definitionOf(tag);
  return definition ? definition.outputs?.block ?? (definition.level === 'figure' ? 'kpi' : null) : null;
}
// A key figure (<score-card>, <bi-value>): a block of key figures, or a figure in a text
export const isFigure = (tag) => ['kpi', 'value'].includes(blockOf(tag));
// The shapes of chart that Slack (data_visualization) and Teams (Chart.*) draw themselves
export const NATIVE_SHAPES = ['bars', 'lines', 'areas', 'pie', 'doughnut', 'bins', 'horizontal-bars'];
export const shapeOf = (tag) => definitionOf(tag)?.outputs?.shape ?? null;
const drawsNatively = (tag) => NATIVE_SHAPES.includes(shapeOf(tag));
export const isSlackChart = drawsNatively;
export const isTeamsChart = drawsNatively;

// The layout tags that have a verdict, as data (src/verdicts.js): the data components have theirs in their definition
export const LAYOUT_VERDICTS = {
  'tab-group': {
    email: { simplified: 'is drawn as stacked sections in the email' },
    slack: { simplified: 'is drawn as stacked sections in Slack' },
    '*': 'pass',
  },
  // Commentary: its text in every message, its values only in the file
  'bi-markdown': {
    '*': 'pass',
    xlsx: { simplified: 'leaves its text out of the file: its values are in "Key figures"' },
    png: { refused: 'is not a chart: <output-png> draws charts only' },
  },
};

// The entries of each channel of a tag, or null for an element that is not a component (text, layout without a verdict)
function entriesOf(tag) {
  const definition = definitionOf(tag);
  if (definition) {
    return channelVerdicts(definition);
  }
  return Object.hasOwn(LAYOUT_VERDICTS, tag) ? LAYOUT_VERDICTS[tag] : null;
}

// The verdict of a component in an output of this kind, { level: pass | simplified | refused, reason }, or null
export function verdictOf(node, kind) {
  const entries = entriesOf(node.tag);
  return entries ? verdictsOf(entries, node.attrs || {})[kind] : null;
}

// What no static output can draw, whatever its channel: [{ attribute, reason }] ({channel} in the reason)
export function problemsOfNode(node) {
  return problemsOf(definitionOf(node.tag)?.outputs?.problems, node.attrs || {});
}

// The components an output draws in place of one (a <bar-chart> per dimension of a <bar-chart-grid>), or null
export function partsOf(node) {
  const parts = definitionOf(node.tag)?.outputs?.parts;
  return parts ? parts(node.attrs || {}) : null;
}

// The table as data, for the reference and its test: tag -> kind -> level (with every attribute that simplifies
// left out). The layout tags, then the definitions.
export function verdictTable() {
  const tags = [...Object.keys(LAYOUT_VERDICTS), ...definitions().map((definition) => definition.tag)];
  return Object.fromEntries(tags.map((tag) => [tag, Object.fromEntries(KINDS.map((kind) => [kind, verdictOf({ tag, attrs: {} }, kind).level]))]));
}

// What the outputs do with each component, as data, for the Python package (bi_components.outputs): { tag: { level,
// verdicts (the entry of each channel, src/verdicts.js), shape, block ('kpi', 'value', 'table' or 'chart'), parts
// (true when the outputs draw other components in its place), problems } }, the layout tags with their verdicts only.
// The manifest of dist/ writes it for the library, `bi-components manifest --components` for components of a page.
export function componentsData(list = definitions(), { layout = true } = {}) {
  const data = layout ? Object.fromEntries(Object.entries(LAYOUT_VERDICTS).map(([tag, verdicts]) => [tag, { level: 'layout', verdicts: Object.fromEntries(KINDS.map((kind) => [kind, verdicts[kind] ?? verdicts['*']])) }])) : {};
  for (const definition of list) {
    const { shape = null, block = null, parts, problems = [] } = definition.outputs || {};
    data[definition.tag] = {
      level: definition.level,
      verdicts: channelVerdicts(definition),
      shape,
      block: typeof block === 'string' ? block : block || shape || definition.level === 'option' || definition.outputs?.svg ? 'chart' : definition.level === 'figure' ? 'kpi' : null,
      parts: typeof parts === 'function',
      problems,
    };
  }
  return data;
}

// The name of a component in a message: <bar-chart id="countries">, or <bar-chart>
export function componentName(node) {
  return node.attrs?.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`;
}

// The name of an output: its id, else its kind
export const outputName = (output) => output.id || output.kind;
