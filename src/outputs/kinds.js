// The outputs of a document, as data: the six tags, what each channel does with each component (the table of
// docs/reference/outputs.md, which tests/outputs.test.mjs compares with this one), the limits of each channel.
// Pure module: browser, Node; python/src/bi_components/outputs/_check.py holds the same verdicts.
//
// A component written as a definition (src/registry.js) brings its own verdicts and its shape; the lists of tags
// below are read from the manifest and the definitions, so that a component cannot be forgotten by the outputs.
import { definitionOf, definitions, levelOf } from '../registry.js';
import '../components/definitions.js';

export const OUTPUT_TAGS = Object.freeze({
  'output-email': 'email',
  'output-teams': 'teams',
  'output-slack': 'slack',
  'output-google-chat': 'google_chat',
  'output-xlsx': 'xlsx',
  'output-png': 'png',
});
// The order of the tab bar, and of the reports
export const KINDS = ['email', 'teams', 'slack', 'google_chat', 'xlsx', 'png'];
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
// The kind of the data components of the library not written as definitions yet: the definitions say their own
const LIBRARY_KINDS = {
  'bar-chart': 'chart', 'line-chart': 'chart', 'area-chart': 'chart', 'pie-chart': 'chart', 'doughnut-chart': 'chart',
  'scatter-chart': 'chart', 'histogram-chart': 'chart', 'waterfall-chart': 'chart',
  'bi-value': 'value', 'data-table': 'table', 'bar-chart-grid': 'explore', 'tables-list': 'explore', 'table-columns': 'explore',
};
const kindOf = (tag) => definitionOf(tag)?.manifest.kind ?? (Object.hasOwn(LIBRARY_KINDS, tag) ? LIBRARY_KINDS[tag] : null);
// The charts: every tag of kind chart of the manifest, those of the definitions included
export const isChart = (tag) => kindOf(tag) === 'chart';
// The components that ask the engine: charts, key figures, tables, explorations
export const isData = (tag) => DATA_KINDS.includes(kindOf(tag));
// A key figure (<score-card>, <bi-value>): a block of key figures in the outputs
export const isFigure = (tag) => tag === 'bi-value' || (definitionOf(tag) ? levelOf(definitionOf(tag)) === 'figure' : false);
// The charts Slack draws itself (data_visualization) and Teams (Chart.*): those of the library, and the definitions
// whose shape they draw
const NATIVE_SHAPES = { slack: ['horizontal-bars'], teams: ['horizontal-bars'] };
const NATIVE = ['bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart', 'histogram-chart'];
const drawsNatively = (channel) => (tag) => NATIVE.includes(tag) || NATIVE_SHAPES[channel].includes(definitionOf(tag)?.outputs?.shape);
export const isSlackChart = drawsNatively('slack');
export const isTeamsChart = drawsNatively('teams');

const has = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== 'false';
const pass = { level: 'pass' };
const simplified = (...reasons) => {
  const kept = reasons.filter(Boolean);
  return kept.length ? { level: 'simplified', reason: kept.join('; ') } : pass;
};
const refused = (reason) => ({ level: 'refused', reason });

const CANNOT = (channel, instead) => refused(`cannot be drawn in ${channel}: take it out of include${instead ? `, or use ${instead}` : ''}`);
const dropped = (attrs, names, channel) => {
  const found = names.filter((name) => has(attrs, name));
  return found.length ? `drops ${found.join(' and ')} in ${channel}` : null;
};
const DROPPED = ['reference', 'annotations'];

const textBars = simplified('is drawn as text bars in Google Chat, 10 at most');
const sparklineText = simplified('is drawn as a sparkline of text in Google Chat, with its first and last values');
const ALL_FILES = { email: pass, xlsx: pass, png: pass };

// The verdict of a component in an output, from its tag and attributes: { level: pass | simplified | refused, reason }
const TABLE = {
  'bar-chart': (attrs) => ({
    ...ALL_FILES,
    teams: simplified(
      has(attrs, 'horizontal') && has(attrs, 'breakdown-by') && !has(attrs, 'stacked') ? 'is drawn with stacked bars in Teams (no horizontal grouped bars)' : null,
      has(attrs, 'compare') ? 'draws its comparison as a second series in Teams' : null,
      dropped(attrs, DROPPED, 'Teams'),
    ),
    slack: simplified(
      has(attrs, 'horizontal') ? 'is drawn with vertical bars in Slack (its charts have no orientation)' : null,
      dropped(attrs, DROPPED, 'Slack'),
    ),
    google_chat: textBars,
  }),
  'line-chart': (attrs) => ({
    ...ALL_FILES,
    teams: simplified(dropped(attrs, DROPPED, 'Teams')),
    slack: simplified(dropped(attrs, DROPPED, 'Slack')),
    google_chat: sparklineText,
  }),
  'area-chart': (attrs) => ({
    ...ALL_FILES,
    teams: simplified('is drawn as a line in Teams (no filled areas)', dropped(attrs, DROPPED, 'Teams')),
    slack: simplified(dropped(attrs, DROPPED, 'Slack')),
    google_chat: sparklineText,
  }),
  'pie-chart': () => ({ ...ALL_FILES, teams: pass, slack: pass, google_chat: simplified('is drawn as text bars of shares in Google Chat') }),
  'doughnut-chart': () => ({ ...ALL_FILES, teams: pass, slack: simplified('is drawn as a pie in Slack'), google_chat: simplified('is drawn as text bars of shares in Google Chat') }),
  'scatter-chart': () => ({ ...ALL_FILES, teams: CANNOT('Teams', 'a data-table'), slack: CANNOT('Slack', 'a data-table'), google_chat: CANNOT('Google Chat', 'a data-table') }),
  'histogram-chart': () => ({
    ...ALL_FILES,
    teams: simplified('is drawn as vertical bars in Teams, its bins as categories'),
    slack: simplified('is drawn as bars in Slack, its bins as categories (20 at most)'),
    google_chat: textBars,
  }),
  'waterfall-chart': () => ({
    ...ALL_FILES,
    teams: simplified('is written as a table of its steps in Teams'),
    slack: simplified('is written as a table of its steps in Slack'),
    google_chat: simplified('is written as a grid of its steps in Google Chat'),
  }),
  'bi-value': () => ({ email: pass, teams: pass, slack: pass, google_chat: pass, xlsx: pass, png: refused('is not a chart: <output-png> draws charts only') }),
  // Commentary: its text in every message, its values only in the file
  'bi-markdown': () => ({
    email: pass, teams: pass, slack: pass, google_chat: pass,
    xlsx: simplified('leaves its text out of the file: its values are in "Key figures"'),
    png: refused('is not a chart: <output-png> draws charts only'),
  }),
  'data-table': (attrs) => {
    const pivot = has(attrs, 'breakdown-by') || has(attrs, 'subtotals');
    const flat = pivot ? 'is flattened: breakdown-by becomes a column, subtotals are left out' : null;
    return {
      email: simplified(flat),
      teams: simplified(flat),
      slack: simplified(flat),
      google_chat: simplified('is written as a grid of 10 rows and 3 columns at most in Google Chat'),
      xlsx: simplified(has(attrs, 'subtotals') ? 'is written without its subtotals' : null),
      png: refused('is not a chart: <output-png> draws charts only'),
    };
  },
  'bar-chart-grid': () => ({
    email: pass, xlsx: pass, png: pass,
    teams: CANNOT('Teams', 'a bar-chart per dimension'),
    slack: CANNOT('Slack', 'a bar-chart per dimension'),
    google_chat: CANNOT('Google Chat', 'a bar-chart per dimension'),
  }),
  'tables-list': () => Object.fromEntries(KINDS.map((kind) => [kind, refused('describes the tables of the page: a static output cannot draw it')])),
  'table-columns': () => Object.fromEntries(KINDS.map((kind) => [kind, refused('describes the tables of the page: a static output cannot draw it')])),
  'tab-group': () => ({
    email: simplified('is drawn as stacked sections in the email'),
    slack: simplified('is drawn as stacked sections in Slack'),
    teams: pass, google_chat: pass, xlsx: pass, png: pass,
  }),
};

const CHANNELS = { teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat' };
const VERDICTS = { pass, simplified, refused };

// The verdicts of a definition: its own, else those of its level. A chart of ECharts (or a definition that draws its
// own SVG, outputs.svg) is an image in the email and the PNG, a table of its answer in a message; a key figure is one everywhere but in a PNG; an element of
// its own is drawn by the live page only.
function definedVerdicts(definition, attrs) {
  if (definition.outputs?.verdicts) {
    return definition.outputs.verdicts(attrs, VERDICTS);
  }
  const level = levelOf(definition);
  if (level === 'option' || typeof definition.outputs?.svg === 'function') {
    return { ...ALL_FILES, ...Object.fromEntries(Object.entries(CHANNELS).map(([kind, name]) => [kind, simplified(`is written as a table of its data in ${name}`)])) };
  }
  if (level === 'figure') {
    return { email: pass, teams: pass, slack: pass, google_chat: pass, xlsx: pass, png: refused('is not a chart: <output-png> draws charts only') };
  }
  return Object.fromEntries(KINDS.map((kind) => [kind, refused('is drawn by the live page only: a static output cannot draw it')]));
}

const entryOf = (tag) => {
  const definition = definitionOf(tag);
  return definition ? (attrs) => definedVerdicts(definition, attrs) : TABLE[tag];
};

// The verdict of a component in an output of this kind, or null for an element that is not a component (text,
// layout without a verdict)
export function verdictOf(node, kind) {
  const entry = entryOf(node.tag);
  return entry ? entry(node.attrs || {})[kind] : null;
}

// The table as data, for the reference and its test: tag -> kind -> level (with every attribute that simplifies
// left out). The tags of the table, then those of the definitions.
export function verdictTable() {
  const tags = [...Object.keys(TABLE), ...definitions().map((definition) => definition.tag)];
  return Object.fromEntries(tags.map((tag) => [tag, Object.fromEntries(KINDS.map((kind) => [kind, entryOf(tag)({})[kind].level]))]));
}

// The name of a component in a message: <bar-chart id="countries">, or <bar-chart>
export function componentName(node) {
  return node.attrs?.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`;
}

// The name of an output: its id, else its kind
export const outputName = (output) => output.id || output.kind;
