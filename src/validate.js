// Checks the HTML of a dashboard before anyone sees it: a self-closed tag, a missing attribute, a measure the
// server does not know, and (warnings: a page may use its own) an attribute that looks like one of the component
// but is not, and a custom element that is not a component. A browser shows nothing for these, without any error; the validator says where, what and how to fix it, in words a model can act on.
//
//   import { validateDashboard } from 'bi-components/validate';
//   const { ok, errors, warnings } = validateDashboard(html, { setup: 'sandbox', dictionary, tables });
//   validateDashboard(html, { setup: 'sandbox', capabilities: await fetchCapabilities(resolveQuery) });
//
// Pure module (no DOM, no network): it runs in the browser and in Node. It reads text and runs nothing: the
// code of <script> blocks is not checked. Every rule about a tag or an attribute comes from src/manifest.js.
import { MANIFEST, SHARED_ATTRIBUTES, bundleManifest } from './manifest.js';
import { OLD_DEFINITION, definitionBlocks, oldDefinitions, readBlock } from './definition_blocks.js';
import { decodeEntities } from './entities.js';
import { viewReference } from './view.js';
import { withViewDefaults } from './outputs/view_defaults.js';
import { RULE_LEVELS, WIDTH_UNITS, NAMED_FORMATS, currencyProblem, figureFormat, isNumberFormat, isPattern, parseFormat } from './format.js';
import { isStateResult } from './state_results.js';
import { STATIC_NAME, STATIC_TAG, attributeProblem, checkQuery, readRows } from './static_data.js';
import { isSafeLink, linkNames, pickColumns } from './components/table_helpers.js';
import { COMPARISONS, COMPARISON_NAME, buildQuerySpec, splitAlias, splitList, parseSort } from './query_spec.js';
import { COMPARISON_METHODS } from './connectors/comparisons.js';
import { PRESETS, isPeriodDefault, isPreset } from './periods.js';
import { capabilitiesDictionary, checkCapabilities } from './capabilities.js';
import { checkTableSpec, validateExpression, validateTableSpec } from './connectors/sql_compiler.js';
import { checkSeriesOptions, parseAnnotations, parseAxis, parseColors, parseReferences } from './components/series.js';
import { chartQuery } from './components/chart_shapes.js';
import { brokenRule } from './checks.js';
import { definitionOf } from './registry.js';
import { extractViews, viewProblems } from './views.js';
import { isPageTag } from './page_tags.js';
import { checkOutputs } from './outputs/check.js';
import { definedBy } from './outputs/scope.js';
import { elements, parseTree } from './outputs/tree.js';
import { scopeDocument } from './outputs/kinds.js';
import { checkDashboardScript, checkOrdinaryScripts, readScript } from './dashboard_script.js';
import { checkMarkdown } from './markdown_check.js';
import { variationError } from './answer.js';

export const SETUPS = ['page', 'backend', 'sandbox'];

const MODE_NAMES = { semantic: 'named measures', table: 'SQL expressions', named: 'named queries' };
const listModes = (modes) => (modes.length ? modes.map((mode) => MODE_NAMES[mode]).join(', ') : 'no query');

// Never reported, even when close to an attribute of the component (`id` and `by`). The second half is IGNORED_ATTRIBUTES of
// src/components/render_guard.js (tests/validate.test.mjs fails when the two differ); `param-*` goes to the server.
const ALWAYS_ACCEPTED = /^(data-|aria-|param-)|^(class|style|id|hidden|slot|role|tabindex|for)$/;

// What a sandboxed frame may not load: its Content Security Policy has no network (buildCsp in
// src/connectors/host-bridge.js). `data:` and `blob:` addresses, and anchors, stay inside the frame.
const RESOURCES = { script: 'src', link: 'href', img: 'src', iframe: 'src' };
const LOCAL_ADDRESS = /^(data:|blob:|about:|#|javascript:)/i;

// The content of these tags is not HTML
const RAW_TEXT = ['script', 'style'];
// Elements that never have content: no closing tag
const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'];

// The classes of layout.css until 1.11, replaced by tags in 1.12.0: class -> tag
// The components that show data, and the filters of the page: a filter in a page of frozen figures (a component
// reads a result of query_data, table="q_...") is an error: the figures of a result never change. With frozenOnly
// (the conversation), every data component must read one.
const DATA_KINDS = ['chart', 'value', 'table', 'explore'];
const PAGE_FILTERS = ['period-filter', 'value-filter', 'option-filter'];
const FROZEN_FILTER = 'Frozen figures (table="q_…") cannot be filtered: remove the filters, or make a live dashboard / artifact to explore.';
const FROZEN_SCRIPT = 'A visual of the conversation has no <script type="dashboard">: its figures never change, and it asks no query. Write the texts from the results of query_data; a script is for an artifact.';
const NOT_FROZEN = (name) => `<${name}> reads no result of query_data: here every component draws one. Call query_data, then cite its name: table="q_...". A live dashboard (named measures, filters) is an artifact.`;
const ROW = 'bi-row';
const OLD_CLASSES = { 'bic-row': 'bi-row', 'bic-dashboard': 'bi-dashboard' };
const oldClasses = (attributes) => {
  const value = attributes.find((attribute) => attribute.name === 'class')?.value || '';
  return value.split(/\s+/).filter((word) => Object.hasOwn(OLD_CLASSES, word));
};

// Names with a hyphen that HTML, SVG and MathML already own: they are not custom elements
const NOT_CUSTOM = ['annotation-xml', 'color-profile', 'font-face', 'font-face-src', 'font-face-uri', 'font-face-format', 'font-face-name', 'missing-glyph'];

// The names 1.6.0 changed (CHANGELOG.md has the whole table). No component reads the old ones: the validator
// says what to write instead.
const RENAMED_TAGS = {
  'ui-filter': '<value-filter dimension="..."> for a dimension, <option-filter option="..."> for an option of the page',
  'date-range-filter': '<period-filter>',
  'simple-value': '<bi-value>',
  'tables-list-chart': '<tables-list>',
  'table-description-chart': '<table-columns>',
};
const RENAMED_ATTRIBUTES = {
  measures: 'measure="a, b"',
  formats: 'format="revenue:eur"',
  lines: 'format="measure:line"',
  'right-axis': 'format="measure:right"',
  'reference-line': 'reference="100000:Target"',
  'reference-label': 'reference="100000:Target"',
  'target-label': 'target="1200000:Budget"',
  granularity: 'time="month"',
  'sparkline-granularity': 'sparkline="month"',
  'sparkline-by': 'sparkline="month"',
  'time-by': 'time="month"',
  time_by: 'time="month"',
  options: 'choices="..."',
};
// The names of version 1, read until 1.5 and removed in 1.6.0. null: nothing replaces it.
const V1_TAGS = {
  'table-chart': '<data-table>',
  'date-range-picker': '<period-filter>',
  'generic-chart': '<bar-chart>, <line-chart>, <pie-chart> or <doughnut-chart>',
  'unytics-app': '<source-table name="..." url="..."> for each table',
};
const V1_ATTRIBUTES = {
  value: 'measure="..."',
  breakdown_by: 'breakdown-by="..."',
  breakdown_limit: 'breakdown-limit="..."',
  sort_by: 'sort-by="revenue desc"',
  order_by: 'sort-by="revenue desc"',
  'order-by': 'sort-by="revenue desc"',
  'sort-asc': 'sort-by="revenue asc"',
  sort_asc: 'sort-by="revenue asc"',
  date_column: 'date-column="..."',
  style_value: null,
};
// What 1.8.0 removed to shorten the grammar (CHANGELOG, 1.8.0). No component reads them either.
// A value of an attribute: attribute -> value -> what to write instead.
const REMOVED_VALUES = {
  time: { auto: 'time alone, which follows the date_granularity option of the page' },
  compare: { auto: 'compare alone, which follows the period_comparison_method option of the page' },
  sparkline: { auto: 'sparkline alone, which follows the date_granularity option of the page' },
};
// An attribute some tags had: tag -> attribute -> what to do instead. An attribute that did nothing on its tag is a
// warning (the dashboard showed the same without it); one that did something is an error.
// '*': every tag that asks for a measure (they all had it); 'chart': every chart.
const NO_AXIS = { level: 'warning', instead: 'a pie has no axis, so it did nothing. Remove it' };
// A component queries again when an attribute changes: a script of the page sets the attribute itself
const setFromScript = (attribute, instead) => ({ level: 'error', instead: `write ${instead}, or set ${attribute} from a script of the page (element.setAttribute('${attribute}', value)): the component queries again` });
const REMOVED_ATTRIBUTES = {
  '*': {
    'measure-option': setFromScript('measure', 'measure="..."'),
    'by-option': setFromScript('by', 'one chart per dimension'),
    'breakdown-by-option': setFromScript('breakdown-by', 'one chart per dimension'),
  },
  chart: { 'hide-axis-names': { level: 'warning', instead: 'the chart shows the names of its axes. Remove it' } },
  'pie-chart': { 'hide-axis-names': NO_AXIS },
  'doughnut-chart': { 'hide-axis-names': NO_AXIS },
};
const removedAttribute = (tag, attribute, definition) => [tag, ...(definition.kind === 'chart' ? ['chart'] : []), ...(definition.attributes.measure ? ['*'] : [])]
  .map((key) => (Object.hasOwn(REMOVED_ATTRIBUTES, key) && Object.hasOwn(REMOVED_ATTRIBUTES[key], attribute) ? REMOVED_ATTRIBUTES[key][attribute] : null))
  .find(Boolean) ?? null;
// The attribute an old name stands for: written, it counts as present (one error, not a second one for a missing measure)
const STANDS_FOR = { measures: 'measure', value: 'measure', 'measure-option': 'measure' };

// The tags the next major version removed: what to write instead
const REMOVED_TAGS = {
  'inline-value': '<bi-value>, the same value, which also takes compare and show',
};

function oldTag(name) {
  if (Object.hasOwn(REMOVED_TAGS, name)) {
    return `<${name}> was removed: write ${REMOVED_TAGS[name]}.`;
  }
  if (Object.hasOwn(RENAMED_TAGS, name)) {
    return `<${name}> was renamed in 1.6.0: write ${RENAMED_TAGS[name]}.`;
  }
  return Object.hasOwn(V1_TAGS, name) ? `<${name}> is a name of version 1, removed in 1.6.0: write ${V1_TAGS[name]}.` : null;
}

function oldAttribute(name) {
  if (Object.hasOwn(RENAMED_ATTRIBUTES, name)) {
    return `"${name}" was renamed in 1.6.0: write ${RENAMED_ATTRIBUTES[name]}.`;
  }
  if (!Object.hasOwn(V1_ATTRIBUTES, name)) {
    return null;
  }
  return V1_ATTRIBUTES[name] ? `"${name}" is a name of version 1, removed in 1.6.0: write ${V1_ATTRIBUTES[name]}.` : `"${name}" is a name of version 1, removed in 1.6.0. Remove it.`;
}

// The settings of a chart the validator reads as the chart does: each parser throws the message of the chart
const CHART_SETTINGS = {
  axis: parseAxis,
  colors: parseColors,
  annotations: parseAnnotations,
  reference: (value) => checkSeriesOptions({ references: parseReferences(value) }),
};

// (decodeEntities, src/entities.js: also read by the outputs, which need nothing else of the validator)
export { decodeEntities };

const TAG = /<(\/?)([A-Za-z][^\s/>]*)/y;
const ATTRIBUTE = /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;


// A small scanner, not an HTML parser: it finds the tags the validator needs (custom elements, whose name
// has a hyphen, and <script>, <link>, <img>, <iframe>), opening and closing, with their attributes and their
// offset in the text. Comments and the content of <script> and <style> are skipped, and so is the content
// of the tags named in `rawText` (the SQL of a <source-view> may hold a "<"). Any element with a class of
// layout.css until 1.11 (bic-row, bic-dashboard) is found too, with its attributes. The closing tag of a tag named in `count` has `children`: the number of elements
// right inside it (unclosed elements end at the closing tag of an element that holds them).
//
//   scanHtml('<bar-chart measure="revenue" stacked></bar-chart>')
//   -> [{ type: 'open', name: 'bar-chart', offset: 0, selfClosed: false,
//         attributes: [{ name: 'measure', value: 'revenue', offset: 11 }, { name: 'stacked', value: null, offset: 29 }] },
//       { type: 'close', name: 'bar-chart', offset: 37 }]
export function scanHtml(html, { rawText = [], count = [] } = {}) {
  const text = String(html ?? '');
  const wanted = (name) => (name.includes('-') && !NOT_CUSTOM.includes(name)) || Object.hasOwn(RESOURCES, name);
  const tags = [];
  const stack = [];  // the elements open: { name, children }, children counted for the tags of `count` only
  let position = 0;
  while (position < text.length) {
    const start = text.indexOf('<', position);
    if (start === -1) {
      break;
    }
    if (text.startsWith('<!--', start)) {
      // From the two hyphens: "<!-->" and "<!--->" are whole comments, as in a browser
      const end = text.indexOf('-->', start + 2);
      position = end === -1 ? text.length : end + 3;
      continue;
    }
    TAG.lastIndex = start;
    const match = TAG.exec(text);
    if (!match) {
      position = start + 1;  // a "<" of the text: "a < b"
      continue;
    }
    const name = match[2].toLowerCase();
    position = TAG.lastIndex;
    if (match[1]) {
      const end = text.indexOf('>', position);
      position = end === -1 ? text.length : end + 1;
      const index = stack.map((element) => element.name).lastIndexOf(name);
      const closed = index === -1 ? null : stack[index];
      stack.length = index === -1 ? stack.length : index;
      if (wanted(name)) {
        tags.push({ type: 'close', name, offset: start, ...(closed && count.includes(name) ? { children: closed.children } : {}) });
      }
      continue;
    }
    const attributes = [];
    let selfClosed = false;
    while (position < text.length) {
      const char = text[position];
      if (char === '>') {
        position += 1;
        break;
      }
      if (char === '/' && text[position + 1] === '>') {
        selfClosed = true;
        position += 2;
        break;
      }
      ATTRIBUTE.lastIndex = position;
      const attribute = /\s|\/|=/.test(char) ? null : ATTRIBUTE.exec(text);
      if (!attribute) {
        position += 1;
        continue;
      }
      // A ">" inside quotes is part of the value: the tag goes on
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? null;
      attributes.push({ name: attribute[1].toLowerCase(), value: value === null ? null : decodeEntities(value), offset: position });
      position = ATTRIBUTE.lastIndex;
    }
    if (wanted(name) || oldClasses(attributes).length) {
      tags.push({ type: 'open', name, offset: start, selfClosed, attributes });
    }
    if (stack.length && count.includes(stack[stack.length - 1].name)) {
      stack[stack.length - 1].children += 1;
    }
    if (!selfClosed && !VOID.includes(name)) {
      stack.push({ name, children: 0 });
    }
    if (!selfClosed && (RAW_TEXT.includes(name) || rawText.includes(name))) {
      const closing = new RegExp(`</${name}(?![\\w-])`, 'ig');
      closing.lastIndex = position;
      const end = closing.exec(text);
      position = end ? end.index : text.length;
    }
  }
  return tags;
}


function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

// The closest of `names`, at an edit distance of 2 or less: "mesure" -> "measure"
function closest(name, names) {
  let best = null;
  let bestDistance = 3;
  for (const candidate of names) {
    if (Math.abs(candidate.length - name.length) >= bestDistance) {
      continue;  // too far whatever the letters: no table to fill for a very long name
    }
    const distance = editDistance(name.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

const quoted = (names) => names.map((name) => `"${name}"`).join(', ');
const oneOf = (names) => (names.length > 1 ? `${quoted(names.slice(0, -1))} or "${names[names.length - 1]}"` : quoted(names));
const shown = (item) => !item.internal;
const names = (list) => (Array.isArray(list) ? list.map((item) => (typeof item === 'string' ? item : item?.name)).filter(Boolean) : null);


// Every attribute a tag reads -> { name, definition }
function spellings(tag) {
  return new Map(Object.entries(tag.attributes).map(([name, definition]) => [name, { name, definition }]));
}

// The attribute to write instead of `name`: a name models often write (`mistakes` in the manifest:
// "group-by", "metric"), or the closest spelling
function suggestAttribute(name, tag) {
  const current = Object.entries(tag.attributes).filter(([, definition]) => shown(definition));
  const mistaken = current.find(([, definition]) => definition.mistakes?.includes(name));
  return mistaken ? mistaken[0] : closest(name, current.map(([attribute]) => attribute));
}


// - html: the dashboard, as text
// - setup: 'page' | 'backend' | 'sandbox'. With 'sandbox', what a sandboxed frame refuses is reported.
// - dictionary: { measures, dimensions, attributes }, each a list of names: the names of the tags without
//   `table` are checked against it. `synonyms` ({ turnover: "revenue" }) gives the name to suggest for a word.
//   measuresDictionary of src/measures.js builds it from a file of measures.
// - tables: { [table]: [columns] }: the expressions of the tags with `table` are checked against it
// - dateColumns: { [table]: column }, as compileSQL takes it: the date column of the tables the page does not
//   declare (a Host, a backend). With it, a time series on a table without a date column is an error there too.
// - capabilities: what the engine answered to { mode: 'capabilities' } (fetchCapabilities of src/capabilities.js).
//   A tag that needs a mode, a comparison or a param the engine does not accept is an error. Its dictionary and its
//   tables are used when `dictionary` and `tables` are not given. null (an engine that does not answer): no check.
//   With `views` in them, a sandboxed dashboard may hold <source-view>: their names and their shape are checked
//   here, their SQL by the server (bi_components.views).
// - manifest: another manifest than the one of the library (a test, a fork)
// - bundle: the manifest of a bundle of your own (bi-components bundle), or of components of your own (bi-components
//   manifest --components): their tags are known, and a component of the library the bundle does not hold is an error
//   (not-in-bundle)
// The components the page defines (a <script type="application/json" data-bi-definition> each, joined by tag to
// BIComponents.define in a script: src/definition_blocks.js) are read from their blocks, never by running a script:
// their tags, their attributes and their checks are checked as those of the library.
// - figures: true warns of a figure typed in the text of a <bi-markdown> (markdown-figure): for a page a model wrote,
//   whose figures must come from the engine. A page written by hand is not warned.
// - scripted: true for the page a dashboard script leaves (the outputs): its script was checked before
// Returns { ok, errors, warnings }: lists of { code, line, tag, attribute, message }, `ok` when no error.
export function validateDashboard(html, { setup, dictionary, tables, dateColumns, capabilities, frozenOnly = false, figures = false, manifest: given = MANIFEST, bundle = null, scripted = false } = {}) {
  let manifest = bundle === null || bundle === undefined ? given : bundleManifest(bundle, given);
  if (setup !== undefined && setup !== null && !SETUPS.includes(setup)) {
    throw new Error(`Unknown setup "${setup}": ${oneOf(SETUPS)}`);
  }
  const engine = capabilities === undefined || capabilities === null ? null : checkCapabilities(capabilities);
  if (engine) {
    dictionary ??= capabilitiesDictionary(engine);
    tables ??= engine.tables ?? null;
  }
  // The comparisons and the params the engine knows, by name: null when it does not say
  const comparisonNames = engine?.comparisons ? engine.comparisons.map((comparison) => comparison.name) : null;
  const paramNames = engine?.params ? Object.keys(engine.params) : null;
  // A dictionary or tables of another shape would skip their checks without a word
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  if (dictionary !== undefined && dictionary !== null) {
    const lists = ['measures', 'dimensions', 'attributes'].filter((key) => dictionary[key] !== undefined && dictionary[key] !== null);
    if (!isObject(dictionary) || !lists.length || !lists.every((key) => Array.isArray(dictionary[key]))) {
      throw new TypeError('dictionary is { measures, dimensions, attributes }, each a list of names');
    }
    const { synonyms } = dictionary;
    if (synonyms !== undefined && synonyms !== null && !(isObject(synonyms) && Object.values(synonyms).every((name) => typeof name === 'string'))) {
      throw new TypeError('dictionary is { measures, dimensions, attributes }, each a list of names, and synonyms: { word: name }');
    }
  }
  if (tables !== undefined && tables !== null && !(isObject(tables) && Object.values(tables).every(Array.isArray))) {
    throw new TypeError('tables is { table: [columns] }: an object with the list of columns of each table');
  }
  if (dateColumns !== undefined && dateColumns !== null && !(isObject(dateColumns) && Object.values(dateColumns).every((column) => typeof column === 'string'))) {
    throw new TypeError('dateColumns is { table: column }: an object with the date column of each table');
  }
  const text = String(html ?? '');
  const sandbox = setup === 'sandbox';
  const errors = [];
  const warnings = [];
  // <source-view> in a sandbox, when the engine takes views: a table of the page, its columns known by the server only
  const viewsTaken = Boolean(engine?.views);
  const views = viewsTaken ? extractViews(text).views : [];
  const viewNames = new Set(views.map((view) => view.name));

  // Rows written in the page (<static-data>): name -> { columns, rows }, or null when they cannot be read (reported once)
  const written = new Map();
  const staticProblems = [];
  if (/<static-data[\s/>]/i.test(text)) {
    const tree = parseTree(text);
    const filled = Boolean(readScript(tree));  // (a dashboard script may write the rows)
    for (const node of Array.from(elements(tree)).filter(({ tag }) => tag === STATIC_TAG)) {
      const name = (node.attrs.name || '').trim();
      const refuse = (message) => staticProblems.push({ offset: node.offset, message });
      if (!name) {
        continue;  // missing-attribute says it
      }
      if (!STATIC_NAME.test(name) || isStateResult(name)) {
        refuse(`<static-data name="${name.slice(0, 60)}">: a name is letters without accents, digits and _, starting with a letter: name="gaps".`);
      }
      if (written.has(name)) {
        refuse(`<static-data name="${name}">: two have this name. Give each its own.`);
        continue;
      }
      const content = node.children.map((child) => child.text ?? '').join('');
      written.set(name, null);
      try {
        written.set(name, readRows(name, content));
        if (!content.trim() && !filled) {
          refuse(`<static-data name="${name}"> has no rows: write them in it, [{"country": "France", "gap": 1200}].`);
        }
      }
      catch (exception) {
        refuse(`${exception.message}.`);
      }
    }
  }

  const lineStarts = [0];
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    lineStarts.push(index + 1);
  }
  const lineOf = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) {
        low = middle;
      }
      else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
  const report = (list, code, offset, tag, attribute, message) => {
    list.push({ code, line: lineOf(offset), ...(tag ? { tag } : {}), ...(attribute ? { attribute } : {}), message });
  };
  const error = (...args) => report(errors, ...args);
  const warning = (...args) => report(warnings, ...args);

  // A rule of format: a level, an operator and a number (bad<0.1). Reported when one of them is wrong.
  const checkRules = (tagName, attribute, rules, at) => {
    for (const rule of rules) {
      if (!RULE_LEVELS.includes(rule.level)) {
        const suggestion = closest(rule.level, RULE_LEVELS);
        error('invalid-value', at, tagName, attribute, `"${rule.word}" in ${attribute}: "${rule.level}" is not a level. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}A rule is good, bad or warn, an operator and a number: bad<0.1.`);
      }
      else if (!Number.isFinite(rule.value)) {
        error('invalid-value', at, tagName, attribute, `"${rule.word}" in ${attribute}: a rule compares with a number, written as the value is (0.1 for 10 %): bad<0.1.`);
      }
    }
  };

  // format="eur, revenue:eur:bar": one format for every measure, and for a column its number format and how the
  // tag draws it (`draws`: line and right on a chart, at most one of bar, heatmap and delta in a table, and
  // sparkline; rules and widths in a table). Any other word is reported, with the closest of the words it could be.
  const checkFormats = (tagName, attribute, definition, value, at) => {
    const numbers = definition.values || [];
    const draws = definition.draws || [];
    const cells = draws.filter((word) => !['line', 'right', 'sparkline'].includes(word));
    const example = cells.length ? 'revenue:eur:bar' : draws.length ? 'revenue:eur, margin_rate:pct:line' : 'revenue:eur';
    const words = `The formats are: ${numbers.join(', ')}, a currency (usd, gbp, currency:USD)${draws.length ? `, and to draw: ${draws.join(', ')}` : ''}.`;
    // currency:XYZ, or a currency without its code
    const badCurrency = (format) => {
      const problem = currencyProblem(format);
      if (problem) {
        error('invalid-value', at, tagName, attribute, `"${format}" in ${attribute}: ${problem}.`);
      }
      return Boolean(problem);
    };
    for (const part of value.split(',')) {
      if (!part.trim()) {
        continue;
      }
      const { shared, entries: [entry] } = parseFormat(part);
      if (shared !== null) {
        if (!badCurrency(shared) && !isNumberFormat(shared, numbers)) {
          const suggestion = closest(shared, numbers);
          error('invalid-value', at, tagName, attribute, `"${shared}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}${words}`);
        }
        continue;
      }
      if (!entry) {
        error('invalid-value', at, tagName, attribute, `"${part.trim()}" in ${attribute} is not column:format. Write for instance ${attribute}="${example}".`);
        continue;
      }
      if (/[()]|::/.test(entry.column)) {
        error('invalid-value', at, tagName, attribute, `"${entry.column}" in ${attribute}: name the measure with as, then use the name: measure="sum(revenue) as revenue" ${attribute}="revenue:eur".`);
      }
      const refused = entry.draw.filter((word) => !draws.includes(word));
      if (refused.length) {
        error('invalid-value', at, tagName, attribute, `"${refused[0]}" in ${attribute}: <${tagName}> does not draw it. ${words}`);
      }
      // Rules and widths are words of a table
      if (!cells.length && (entry.rules.length || entry.width)) {
        error('invalid-value', at, tagName, attribute, `"${entry.rules[0]?.word || entry.width}" in ${attribute}: rules and widths are for tables and key figures, not <${tagName}>.`);
      }
      checkRules(tagName, attribute, entry.rules, at);
      if (entry.format !== null && /^\d+(\.\d+)?[a-z]+$/i.test(entry.format) && cells.length) {
        error('invalid-value', at, tagName, attribute, `"${entry.format}" in ${attribute}: a width is a number with ${WIDTH_UNITS.join(', ')}: ${entry.column}:14em.`);
      }
      else if (entry.format !== null && badCurrency(entry.format)) {
        // reported
      }
      else if (entry.format !== null && !isNumberFormat(entry.format, numbers)) {
        const twice = [...draws, 'line', 'right', 'bar', 'heatmap', 'delta', 'sparkline'].includes(entry.format.toLowerCase());
        const suggestion = twice ? null : closest(entry.format, [...numbers, ...draws]);
        error('invalid-value', at, tagName, attribute, twice
          ? `"${entry.column}" has "${entry.format}" twice in ${attribute}: write each word once.`
          : `"${entry.format}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}${words}`);
      }
      else if (entry.draw.filter((word) => cells.includes(word)).length > 1) {
        error('invalid-value', at, tagName, attribute, `"${entry.column}" has two cell formats in ${attribute}: one per column, among ${cells.join(', ')}.`);
      }
    }
  };

  // The components the page defines (src/definition_blocks.js): tags of the manifest from here on, read from their
  // blocks of JSON, with what define would refuse. Their scripts are never read, but to refuse the earlier form with the manifest in the code.
  const libraryTags = [...Object.keys(manifest.tags), ...(manifest.bundle?.absent || [])];
  const definedTags = { ...manifest.tags };
  const inline = [];
  for (const { text: json, offset } of definitionBlocks(text)) {
    const { tag, definition, problems } = readBlock(json, { attributes: SHARED_ATTRIBUTES, tags: libraryTags });
    for (const problem of problems) {
      error('invalid-definition', offset, tag, null, problem);
    }
    if (!definition) {
      continue;
    }
    if (Object.hasOwn(definedTags, tag)) {
      error('invalid-definition', offset, tag, null, `BIComponents.define refuses <${tag}>: it is defined twice in the page.`);
      continue;
    }
    const { kind, summary, example, requires, attributes } = definition.manifest;
    definedTags[tag] = { kind, summary, example, requires: requires || [], attributes, inline: true };
    inline.push(definition);
  }
  const inlineChecks = Object.fromEntries(inline.map((definition) => [definition.tag, definition.query.check]));
  for (const offset of oldDefinitions(text)) {
    error('invalid-definition', offset, null, null, OLD_DEFINITION);
  }
  manifest = { ...manifest, tags: definedTags };
  const tagNames = Object.keys(manifest.tags);
  const currentTags = tagNames.filter((name) => shown(manifest.tags[name]));
  const rawText = tagNames.filter((name) => manifest.tags[name].content === 'sql');
  const dictionaryNames = {
    measures: names(dictionary?.measures),
    dimensions: names(dictionary?.dimensions),
    attributes: names(dictionary?.attributes),
  };
  const synonyms = dictionary?.synonyms || {};

  const open = Object.create(null);  // name -> the offsets of its opening tags that wait for their closing tag
  // The date columns, checked once the whole page is read: a <source-table> may come after the components
  const sources = Object.create(null);  // name -> { tag, dateColumn } of the first <source-table> or <source-view> of that name
  const dated = [];  // the tags with `table` the period of the page applies to, or that need a date column
  let periodFilter = false;
  // Frozen figures (table="q_..."): no filter of the page next to them
  const pageFilters = [];  // the offsets and names of the <period-filter>, <value-filter> and <option-filter>
  let frozenData = 0;
  let components = 0;
  let outputTags = 0;
  let unknownTags = 0;

  for (const element of scanHtml(text, { rawText, count: [ROW] })) {
    const { name, offset } = element;

    // class="bic-row" and class="bic-dashboard": tags since 1.12.0
    if (element.type === 'open') {
      for (const word of oldClasses(element.attributes)) {
        const at = element.attributes.find((attribute) => attribute.name === 'class').offset;
        error('renamed', at, name, 'class', `class="${word}" was replaced in 1.12.0 by a tag: write <${OLD_CLASSES[word]}>...</${OLD_CLASSES[word]}> instead of <${name} class="${word}">...</${name}>.`);
      }
      if (!name.includes('-') && !Object.hasOwn(RESOURCES, name)) {
        continue;
      }
    }

    if (Object.hasOwn(RESOURCES, name)) {
      const address = element.attributes?.find((attribute) => attribute.name === RESOURCES[name])?.value?.trim();
      // The line that loads bi-components.js or layout.css (a Claude artifact, a page of your own): the frame of
      // embedDashboard removes it, and has both already (src/page_tags.js)
      if (element.type === 'open' && isPageTag(name, element.attributes)) {
        continue;
      }
      if (sandbox && address && !LOCAL_ADDRESS.test(address)) {
        warning('external-resource', offset, name, RESOURCES[name], `<${name} ${RESOURCES[name]}="${address}">: a sandboxed frame cannot load an address, unless the Host allows this one. Put the code or the styles in the page itself.`);
      }
      continue;
    }

    const tag = Object.hasOwn(manifest.tags, name) ? manifest.tags[name] : undefined;
    if (element.type === 'close') {
      const opened = open[name]?.pop();
      // A row of one element is a column: what it holds takes the whole width, as it would without it
      if (name === ROW && opened !== undefined && element.children < 2) {
        warning('row-children', opened, name, null, `<${ROW}> holds ${element.children ? 'one element' : 'nothing'}: it puts two elements or more side by side. Put in it the elements to show next to each other, or remove it.`);
      }
      continue;
    }
    // Any custom element closes as a component does: self-closed or not closed, it swallows what follows
    if (element.selfClosed) {
      error('self-closed-tag', offset, name, null, `<${name} ... /> does not close the tag in HTML: what follows ends up inside it and disappears. Write <${name} ...></${name}>.`);
    }
    else {
      (open[name] ||= []).push(offset);
    }
    // A custom element that is not a component is accepted: a page may define its own. A warning, in case it
    // was meant as a component; its attributes are its own and are not checked.
    if (!tag && oldTag(name)) {
      error('renamed', offset, name, null, oldTag(name));
      unknownTags += 1;
      continue;
    }
    if (!tag && manifest.bundle?.absent.includes(name)) {
      error('not-in-bundle', offset, name, null, `<${name}> is not available in this bundle: write one of its components (${currentTags.filter((current) => DATA_KINDS.includes(manifest.tags[current].kind)).map((current) => `<${current}>`).join(', ')}), or build the bundle again with import 'bi-components/tags/${name}'.`);
      unknownTags += 1;
      continue;
    }
    if (!tag) {
      const suggestion = closest(name, currentTags);
      warning('unknown-tag', offset, name, null, `<${name}> is not a component: it is left as your own custom element. ${suggestion ? `If you meant a component: <${suggestion}>.` : `The components are: ${currentTags.map((current) => `<${current}>`).join(', ')}.`}`);
      unknownTags += 1;
      continue;
    }
    components += 1;
    outputTags += tag.kind === 'output' ? 1 : 0;
    periodFilter ||= name === 'period-filter';
    if (sandbox && tag.kind === 'source' && !(viewsTaken && tag.sandbox === 'engine')) {
      const unless = tag.sandbox === 'engine' ? ', unless the engine takes views (views in its capabilities)' : '';
      error('not-allowed-in-sandbox', offset, name, null, `<${name}> does not work in a sandboxed dashboard: the frame has no network, its data comes from the Host${unless}. Remove it.`);
    }
    // <url-state>: the frame cannot read or write the address of the page. The app keeps the selection there.
    if (sandbox && tag.sandbox === 'ignored') {
      warning('ignored-in-sandbox', offset, name, null, `<${name}> has no effect in a sandboxed dashboard: the app keeps the selection in the address (readUrlState and writeUrlState). Remove it.`);
    }

    // The attributes as the components read them: the first of a name wins, as in a browser
    const known = spellings(tag);
    const attrs = Object.create(null);  // no inherited name: constructor="..." is an attribute like another
    const present = new Set();  // by current spelling
    const offsets = Object.create(null);
    const writtenFor = Object.create(null);  // attribute of the component -> the unknown names that look like it
    for (const attribute of element.attributes) {
      if (attribute.name in attrs) {
        continue;
      }
      attrs[attribute.name] = attribute.value ?? '';
      offsets[attribute.name] = attribute.offset;
      if (known.has(attribute.name)) {
        present.add(known.get(attribute.name).name);
      }
    }
    // An attribute that reads the view (src/view.js), $name or $name|fallback: checked with its fallback, else not at
    // all (its value is chosen in the page); it counts as written
    for (const [attribute, value] of Object.entries(attrs)) {
      const reference = viewReference(value);
      if (reference && reference.fallback !== null) {
        attrs[attribute] = reference.fallback;
      }
      else if (reference) {
        delete attrs[attribute];
      }
    }
    const hasTable = Boolean(tag.attributes.table && (attrs.table || '').trim());
    const onRows = hasTable && written.has(attrs.table.trim());
    if (DATA_KINDS.includes(tag.kind)) {
      if (hasTable && isStateResult(attrs.table)) {
        frozenData += 1;
      }
      else if (frozenOnly) {
        error('not-frozen', offset, name, null, NOT_FROZEN(name));
      }
    }
    if (PAGE_FILTERS.includes(name)) {
      pageFilters.push({ name, offset });
    }
    // One measure per component, unless its `measure` takes a list
    const oneMeasure = tag.attributes.measure?.type === 'measure';
    const several = `<${name}> shows one measure. Write one <${name}> per measure${manifest.tags['data-table'] && name !== 'data-table' ? ', or a <data-table measure="..."> for several' : ''}.`;

    for (const [attribute, value] of Object.entries(attrs)) {
      const at = offsets[attribute];
      if (ALWAYS_ACCEPTED.test(attribute)) {
        checkParam(name, attribute, at);
        continue;
      }
      if (!known.has(attribute)) {
        const removed = removedAttribute(name, attribute, tag);
        if (removed) {
          (removed.level === 'warning' ? warning : error)(removed.level === 'warning' ? 'ignored-attribute' : 'renamed', at, name, attribute, `"${attribute}" was removed from <${name}> in 1.8.0: ${removed.instead}.`);
          if (STANDS_FOR[attribute]) {
            present.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        if (oldAttribute(attribute)) {
          error('renamed', at, name, attribute, oldAttribute(attribute));
          if (STANDS_FOR[attribute]) {
            present.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        // Any attribute is accepted: the page may use it (onclick, x-data, hx-get, its own CSS). Only one that
        // looks like an attribute of the component is reported, as a warning: "group-by" is a "by" that is read
        // by nobody. If the component needs that attribute, the missing-attribute error says which was written.
        const suggestion = suggestAttribute(attribute, tag);
        if (suggestion) {
          (writtenFor[suggestion] ||= []).push(attribute);
          warning('unknown-attribute', at, name, attribute, `<${name}> has no "${attribute}" attribute: it is ignored. Did you mean "${suggestion}"?`);
        }
        continue;
      }
      const { name: current, definition } = known.get(attribute);
      if (sandbox && current === 'where') {
        // The Host refuses it (sanitizeSpec in src/connectors/host-bridge.js): free SQL from an untrusted page
        error('not-allowed-in-sandbox', at, name, attribute, `"where" is refused in a sandboxed dashboard: it is free SQL. Use a <value-filter>, or put the condition in the measure: sum(case when ... then revenue end).`);
      }
      if (sandbox && current === 'date-column' && value.trim() && !/^\w{1,100}$/.test(value.trim())) {
        // The Host takes a column name only (sanitizeSpec): an expression would fail every query of the component
        error('not-allowed-in-sandbox', at, name, attribute, `date-column="${value.trim()}" is refused in a sandboxed dashboard: write the name of a column (letters, digits and _), not an expression.`);
      }
      // min on a list, choices on a range: read by another type only
      const type = (attrs.type || 'select').trim();
      if (definition.types && !definition.types.includes(type)) {
        warning('ignored-attribute', at, name, attribute, `"${attribute}" does nothing with type="${type}" on <${name}>: remove it.`);
      }
      if (definition.only === 'table' && !hasTable) {
        error('wrong-mode', at, name, attribute, `"${attribute}" only works with table="...", where measure and by are SQL expressions. Remove it, or add table.`);
      }
      else if (definition.only === 'semantic' && hasTable) {
        error('wrong-mode', at, name, attribute, `"${attribute}" only works without table, with the measures the server knows. Remove it, or remove table.`);
      }

      const trimmed = value.trim();
      // An enum without a value is the default of the component: <line-chart time>
      const wrong = definition.type === 'enum' && trimmed && (definition.list ? splitList(trimmed) : [trimmed]).find((word) => !definition.values.includes(word));
      if (wrong && Object.hasOwn(REMOVED_VALUES, current) && Object.hasOwn(REMOVED_VALUES[current], wrong)) {
        error('renamed', at, name, attribute, `${attribute}="${wrong}" was removed in 1.8.0: write ${REMOVED_VALUES[current][wrong]}.`);
      }
      else if (wrong && definition.open && COMPARISON_NAME.test(wrong)) {
        // A name of the engine (compare="yoy_364"): checked against its capabilities when they are given
        // (comparison-not-accepted), else only when it is no method the engines of the components know
        if (!comparisonNames && !Object.hasOwn(COMPARISON_METHODS, wrong)) {
          warning('invalid-value', at, name, attribute, `${attribute}="${wrong}" is not ${definition.values.join(', ')} nor a comparison the components know (${Object.keys(COMPARISON_METHODS).join(', ')}): it works only if the engine declares it. Give the capabilities of the engine to check it.`);
        }
      }
      else if (wrong && current === 'variation') {
        // (the words of the file of measures and of the columns of an answer: src/answer.js)
        error('invalid-value', at, name, attribute, variationError(wrong));
      }
      else if (wrong) {
        const suggestion = closest(wrong, definition.values);
        error('invalid-value', at, name, attribute, `${attribute}="${value}" is not a value of "${attribute}" on <${name}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}The values are: ${definition.values.join(', ')}.`);
      }
      else if (definition.type === 'integer' && !/^\d+$/.test(trimmed)) {
        error('invalid-value', at, name, attribute, `${attribute}="${value}" is not a whole number. Write for instance ${attribute}="10".`);
      }
      else if (definition.type === 'json') {
        try {
          JSON.parse(value);
        }
        catch (exception) {
          error('invalid-value', at, name, attribute, `The value of "${attribute}" is not JSON (${exception.message}). Write for instance ${attribute}='{"key": "value"}'.`);
        }
      }
      else if (definition.type === 'formats') {
        checkFormats(name, attribute, definition, value, at);
      }
      else if (definition.type === 'format') {
        // A key figure: its format, then rules (pct:bad<0.1)
        const { format: own, rules } = figureFormat(value, attrs.measure);
        const problem = currencyProblem(own);
        if (problem) {
          error('invalid-value', at, name, attribute, `"${own}" in ${attribute}: ${problem}.`);
        }
        else if (own && !isNumberFormat(own) && !isPattern(own)) {
          const figure = splitList(attrs.measure).map((one) => splitAlias(one).alias || one)[0] || 'revenue';
          const last = own.slice(own.lastIndexOf(':') + 1).trim();
          const other = own.includes(':') && (isNumberFormat(last) || isPattern(last));
          const suggestion = other ? last : closest(last, NAMED_FORMATS);
          error('invalid-value', at, name, attribute, `${attribute}="${value}" is not a format of <${name}>${other ? `, which has one measure, ${figure}` : ''}. Write ${attribute}="${suggestion || 'eur'}" (or "${figure}:${suggestion || 'eur'}"): ${NAMED_FORMATS.join(', ')}, a currency (usd, gbp, currency:USD) or a spreadsheet pattern (#,##0.0).`);
        }
        checkRules(name, attribute, rules, at);
      }
      else if (tag.kind === 'chart' && Object.hasOwn(CHART_SETTINGS, current)) {
        try {
          CHART_SETTINGS[current](value);
        }
        catch (exception) {
          error('invalid-value', at, name, attribute, exception.message);
        }
      }
      if (name === 'period-filter') {
        checkPeriod(name, attribute, current, value, at);
      }
      if (current === 'link' && tag.kind !== 'output') {
        checkLink(name, attribute, value, attrs, at);
      }
      if (definition.type === 'measure' && oneMeasure && splitList(value).length > 1) {
        error('several-measures', at, name, attribute, `${attribute}="${value}" has ${splitList(value).length} measures. ${several}`);
      }

      if (!hasTable) {
        checkNames(name, attribute, current, definition, value, at, Boolean('time' in attrs));
      }
    }

    // repeat-by: one second dimension per chart, and one measure (checkSeriesOptions in src/components/series.js)
    if (present.has('repeat-by') && tag.attributes['repeat-by']) {
      const measures = splitList(attrs.measure ?? attrs.value);
      if (present.has('breakdown-by')) {
        error('conflicting-attributes', offsets['repeat-by'], name, 'repeat-by', `breakdown-by and repeat-by cannot be used together on <${name}>: a chart takes one second dimension. Keep one of the two.`);
      }
      else if (measures.length > 1) {
        error('conflicting-attributes', offsets['repeat-by'], name, 'repeat-by', `repeat-by takes one measure: write one <${name}> per measure, or measure="${measures[0]}".`);
      }
    }

    // type="range": its bounds are min and max, or read from the table
    if ((attrs.type || '').trim() === 'range' && tag.attributes.min && !hasTable && !(present.has('min') && present.has('max'))) {
      error('missing-attribute', offset, name, 'min', `<${name} type="range"> needs min and max, or table to read them from the data: min="0" max="1000".`);
    }

    for (const group of tag.requires || []) {
      const members = group;
      if (!members.some((member) => present.has(member))) {
        const example = tag.example ? ` As in ${tag.example}` : '';
        const written = members.flatMap((member) => (writtenFor[member] || []).map((attribute) => `"${attribute}" is not "${member}"`));
        const hint = written.length ? ` ${written.join(', ')}.` : '';
        error('missing-attribute', offset, name, members[0], `<${name}> needs ${members.length > 1 ? `one of these attributes: ${members.join(', ')}` : `a "${members[0]}" attribute`}.${hint}${example}`);
      }
    }

    // Subtotals group the rows by the first dimensions: with one, there is no group
    if (tag.attributes.subtotals && 'subtotals' in attrs && attrs.subtotals !== 'false' && splitList(attrs.by).length < 2) {
      warning('subtotals-one-dimension', offsets.subtotals, name, 'subtotals', `<${name} subtotals> needs two dimensions or more in by: by="country, category". With one, it shows no subtotal.`);
    }

    // What the manifest cannot say: two measures on a scatter chart... (query.check of the component, as data: that of
    // the registry, of a block of the page, or of the manifest of a bundle)
    const broken = brokenRule(definitionOf(name)?.query?.check ?? inlineChecks[name] ?? manifest.bundle?.components?.[name]?.check, attrs);
    if (broken) {
      error(broken.code, offset, name, null, broken.message);
    }

    if (engine) {
      checkModes(name, tag, attrs, present, hasTable, offset, offsets);
    }
    if (onRows) {
      checkRows(name, tag, attrs, offset, offsets);
    }
    else if (hasTable && (tables || setup !== 'page')) {
      checkTableQuery(name, tag, attrs, offset);
    }

    // A source of the page gives its tables a date column. In a sandbox it does not run (refused above).
    const sourceName = (attrs.name || '').trim();
    if (tag.kind === 'source' && tag.attributes['date-column'] && sourceName && (!sandbox || (viewsTaken && tag.sandbox === 'engine')) && !Object.hasOwn(sources, sourceName)) {
      sources[sourceName] = { tag: name, dateColumn: (attrs['date-column'] || '').trim() || null };
    }
    if (hasTable && tag.attributes['date-column'] && !isStateResult(attrs.table) && !onRows) {
      dated.push({ name, offset, attrs, offsets, needs: dateNeeds(tag, attrs) });
    }
  }

  // What a tag with `table` asks of the date column of its table (timeColumn in src/connectors/sql_compiler.js
  // throws without one; the comparison of a <score-card> needs it to move the period):
  // [{ attribute, written }], empty when it only follows the period of the page
  function dateNeeds(tag, attrs) {
    const needs = [];
    const written = (attribute) => (attrs[attribute] ? `${attribute}="${attrs[attribute]}"` : attribute);
    const time = tag.attributes.time;
    if (time && 'time' in attrs && (!time.list || splitList(attrs.time).length)) {
      needs.push({ attribute: 'time', written: written('time') });
    }
    if (tag.attributes.format?.draws?.includes('sparkline')) {
      const sparklines = parseFormat(attrs.format).entries.filter((entry) => entry.sparkline);
      if (sparklines.length) {
        needs.push({ attribute: 'format', written: `${sparklines[0].column}:sparkline in format` });
      }
    }
    else if (tag.attributes.sparkline && 'sparkline' in attrs) {
      needs.push({ attribute: 'sparkline', written: written('sparkline') });
    }
    if (tag.attributes.compare && tag.attributes.compare.only !== 'semantic' && 'compare' in attrs) {
      needs.push({ attribute: 'compare', written: written('compare') });
    }
    return needs;
  }

  // The date column of each tag: its own date-column, else the one of the <source-table> (or <source-view>) of its
  // table, else dateColumns. A table the page does not declare is checked only with dateColumns: it may have a date
  // column elsewhere (a Host, a backend), and saying nothing beats a false alarm.
  const checkedDateColumns = new Set();
  for (const { name, offset, attrs, offsets, needs } of dated) {
    const table = attrs.table.trim();
    if ((attrs['date-column'] || '').trim()) {
      continue;  // with tables, checkTableQuery checks it as an expression of the query
    }
    const source = Object.hasOwn(sources, table) ? sources[table] : null;
    const fromOption = dateColumns && Object.hasOwn(dateColumns, table) ? dateColumns[table].trim() || null : null;
    const column = source?.dateColumn || fromOption;
    const where = source ? `<${source.tag} name="${table}">` : 'dateColumns';
    if (column) {
      // A date column of the source or of dateColumns is not in the query of the tag: checked here, once per table
      if (tables && Object.hasOwn(tables, table) && !checkedDateColumns.has(table)) {
        checkedDateColumns.add(table);
        try {
          validateExpression(column, tables[table]);
        }
        catch (exception) {
          error('invalid-table-query', offset, name, null, `The date column of ${table} (${source?.dateColumn ? `date-column="${column}" on ${where}` : `dateColumns: "${column}"`}): ${exception.message}. The columns of ${table} are: ${tables[table].join(', ')}.`);
        }
      }
      continue;
    }
    if (!source && !dateColumns) {
      continue;
    }
    const fix = source ? `add date-column="..." on <${name}> or on ${where}` : `add date-column="..." on <${name}>, or the table to dateColumns`;
    if (needs.length) {
      const what = needs.map((need) => need.written);
      error('missing-date-column', offsets[needs[0].attribute], name, needs[0].attribute, `${what.join(' and ')} on <${name} table="${table}"> ${what.length > 1 ? 'need' : 'needs'} the date column of ${table}, and none is known: ${fix}.${source?.tag === 'source-table' ? ` As in <source-table name="${table}" url="..." date-column="date">.` : ''}`);
    }
    else if (periodFilter) {
      // whereClause applies the period only with a date column: without one, the component shows every date
      warning('period-ignored', offset, name, null, `The period of the <period-filter> does not apply to <${name} table="${table}">: ${table} has no date column, so it shows every date. To filter it, ${fix}.`);
    }
  }

  // link="https://shop.example.com/stores/{store}": an address a link may open, and names that are columns
  // <period-filter>: `default` is a preset or two dates, `presets` lists presets (one list: PRESETS of periods.js).
  // The component leaves out what it does not know: a period left open, a preset missing from the list.
  function checkPeriod(tagName, attribute, current, value, at) {
    const words = `The presets are ${PRESETS.slice(0, 3).join(', ')}, <N>d, <N>m (the last N days or months), ${PRESETS.slice(3).join(', ')}`;
    if (current === 'default' && value.trim() && !isPeriodDefault(value)) {
      const suggestion = closest(value.trim(), PRESETS);
      error('invalid-value', at, tagName, attribute, `${attribute}="${value}" is neither a preset nor two dates: the period would be left open. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}${words}; or two dates: ${attribute}="2026-06-01, 2026-11-30".`);
    }
    if (current === 'presets') {
      const wrong = splitList(value).map((item) => item.split(':')[0].trim()).find((word) => !isPreset(word));
      if (wrong !== undefined) {
        const suggestion = closest(wrong, PRESETS);
        error('invalid-value', at, tagName, attribute, `"${wrong}" in ${attribute} is not a preset: it is left out. ${suggestion ? `Did you mean "${suggestion}"? ` : ''}${words}.`);
      }
    }
  }

  function checkLink(tagName, attribute, value, attrs, at) {
    if (!isSafeLink(value.replace(/\{[^{}]*\}/g, 'x'))) {
      error('invalid-value', at, tagName, attribute, `${attribute}="${value}": a link is an http or https address, or one relative to the page. Write for instance ${attribute}="https://shop.example.com/stores/{store}".`);
      return;
    }
    const columns = [...splitList(attrs.by), ...splitList(attrs.attributes), ...splitList(attrs.measure ?? attrs.value)];
    const names = linkNames(value);
    if (!names.length) {
      error('invalid-value', at, tagName, attribute, `${attribute}="${value}" names no column: write the column whose value goes in the address between braces, ${attribute}="https://shop.example.com/stores/{store}".`);
    }
    for (const written of names) {
      if (!pickColumns([written], columns).length) {
        error('invalid-value', at, tagName, attribute, `{${written}} in ${attribute} is not a column of the table. The columns are: ${columns.map((column) => splitAlias(column).alias || column).join(', ')}.`);
      }
    }
  }

  // What the engine accepts, when it said it (capabilities): the mode of the queries of a tag, its comparison, the
  // comparisons an <option-filter> offers. Named queries come from scripts, which are not read.
  function checkModes(tagName, tag, attrs, present, hasTable, offset, offsets) {
    const modes = engine.modes;
    const type = (attrs.type || 'select').trim();
    const asksMeasures = Object.entries(tag.attributes).some(([attribute, definition]) => (definition.type === 'measure' || definition.type === 'measures') && !definition.internal && present.has(attribute));
    // <value-filter dimension="..."> without choices reads the values of its dimension from the engine
    const asksValues = tag.kind === 'filter' && present.has('dimension') && !present.has('choices') && Boolean(tag.attributes.choices?.types?.includes(type));
    // A result of query_data (table="q_..."): read from the page, not asked of the engine
    if (hasTable && !modes.includes('table') && !isStateResult(attrs.table) && !written.has(attrs.table.trim())) {
      const instead = modes.includes('semantic') ? ' Remove table, and use the measures and dimensions the engine knows.' : '';
      error('mode-not-accepted', offsets.table ?? offset, tagName, 'table', `The engine does not accept SQL expressions (table="..."): it accepts ${listModes(modes)}.${instead}`);
    }
    else if (!hasTable && (asksMeasures || asksValues) && !modes.includes('semantic')) {
      const instead = modes.includes('table') ? ' Add table="..." and write SQL expressions.' : '';
      error('mode-not-accepted', offset, tagName, null, `The engine does not accept named measures and dimensions: it accepts ${listModes(modes)}.${instead}`);
    }
    if (!comparisonNames) {
      return;
    }
    const known = comparisonNames.length ? `The engine knows: ${comparisonNames.join(', ')}.` : 'The engine compares no period.';
    const compare = (attrs.compare ?? '').trim();
    const method = Object.hasOwn(COMPARISONS, compare) ? COMPARISONS[compare] : compare;
    if (!hasTable && tag.attributes.compare && 'compare' in attrs && method && COMPARISON_NAME.test(method) && compare !== 'auto' && !comparisonNames.includes(method)) {
      const asks = method === compare ? '' : ` asks the engine for "${method}", which it`;
      error('comparison-not-accepted', offsets.compare, tagName, 'compare', `compare="${compare}"${asks || ' is a comparison the engine'} does not know. ${known}`);
    }
    if (tagName === 'option-filter' && (attrs.option || '').trim() === 'period_comparison_method') {
      for (const choice of splitList(attrs.choices)) {
        const word = choice.split(':')[0].trim();
        const method = Object.hasOwn(COMPARISONS, word) ? COMPARISONS[word] : word;
        if (method && !comparisonNames.includes(method)) {
          error('comparison-not-accepted', offsets.choices, tagName, 'choices', `"${word}" in choices is a comparison the engine does not know. ${known}`);
        }
      }
    }
  }

  // param-xxx: a param the engine reads, when it listed them (capabilities)
  function checkParam(tagName, attribute, at) {
    if (!paramNames || !attribute.startsWith('param-') || attribute.length <= 6) {
      return;
    }
    const param = attribute.slice(6).replace(/-/g, '_');
    if (!paramNames.includes(param)) {
      const suggestion = closest(param, paramNames);
      const list = paramNames.length ? `The params of the engine are: ${paramNames.join(', ')}.` : 'The engine reads no param.';
      error('unknown-param', at, tagName, attribute, `The engine does not read the param "${param}".${suggestion ? ` Did you mean "param-${suggestion.replace(/_/g, '-')}"?` : ''} ${list}`);
    }
  }

  // A name of the dictionary, for the tags without `table`
  function checkNames(tagName, attribute, current, definition, value, at, timeSeries) {
    const check = (written, allowed, code, what) => {
      if (!allowed || allowed.includes(written)) {
        return;
      }
      // A synonym of the file of measures ("turnover" for "revenue"), then the closest spelling
      const synonym = Object.hasOwn(synonyms, written) && allowed.includes(synonyms[written]) ? synonyms[written] : null;
      const suggestion = synonym || closest(written, allowed);
      const list = allowed.length < 30 ? ` The ${what}s are: ${allowed.join(', ')}.` : '';
      error(code, at, tagName, attribute, `"${written}" is not a ${what} the server knows.${suggestion ? ` Did you mean "${suggestion}"?` : ''}${list}`);
    };
    if (current === 'sort-by') {
      const { sort_by: sortBy } = parseSort(value);
      const { measures, dimensions, attributes } = dictionaryNames;
      // A time series may be sorted by its date, whose name is the server's
      if (sortBy && measures && dimensions && !timeSeries) {
        check(sortBy, [...measures, ...dimensions, ...(attributes || [])], 'unknown-measure', 'measure or dimension');
      }
    }
    else if (definition.type === 'measure' || definition.type === 'measures') {
      splitList(value).forEach((written) => check(written, dictionaryNames.measures, 'unknown-measure', 'measure'));
    }
    else if (definition.type === 'dimension' || definition.type === 'dimensions') {
      const described = current === 'attributes' || current === 'color';  // columns that describe a dimension: their own list
      splitList(value).forEach((written) => check(written, described ? dictionaryNames.attributes : dictionaryNames.dimensions, 'unknown-dimension', described ? 'attribute' : 'dimension'));
    }
  }

  // The query of a tag with `table`, checked as a Host checks it, or against `tables` when given
  function checkTableQuery(tagName, tag, attrs, offset) {
    // `where` has its own check: here it would hide the other problems of the query
    const { where: _, ...rest } = attrs;
    // A filter asks for the values of its dimension
    const queryAttrs = tag.kind === 'filter' ? { table: rest.table, by: rest.dimension } : rest;
    try {
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === 'measures' }), queryAttrs);
      // A view of the page: its columns are known by the server, which checks its SQL
      // A result of query_data (table="q_..."): its columns are in the entry of state the server writes
      const view = (viewNames.has(spec.table) || isStateResult(spec.table)) && !(tables && Object.hasOwn(tables, spec.table));
      if (tables && !view && !Object.hasOwn(tables, spec.table)) {
        throw new Error(`Unknown table: ${spec.table}`);  // table="constructor" is not a table
      }
      if (tables && !view) {
        validateTableSpec(spec, tables);
      }
      else {
        checkTableSpec(spec);
      }
    }
    catch (exception) {
      const known = [...Object.keys(tables || {}), ...Array.from(viewNames)];
      const hint = tables && /^Unknown table/.test(exception.message) ? (known.length || !viewsTaken ? ` The tables are: ${known.join(', ')}.` : ' Write a <source-view> of that name.')
        : tables && Object.hasOwn(tables, queryAttrs.table?.trim()) && /^Unknown column/.test(exception.message) ? ` The columns of ${queryAttrs.table.trim()} are: ${tables[queryAttrs.table.trim()].join(', ')}.`
        : '';
      error('invalid-table-query', offset, tagName, null, `${exception.message}.${hint}`);
    }
  }

  // The query of a tag on rows written in the page (<static-data>)
  function checkRows(tagName, tag, attrs, offset, offsets) {
    const name = attrs.table.trim();
    const refused = attributeProblem(tagName, attrs);
    if (refused) {
      error('static-data', offsets[refused.attribute] ?? offset, tagName, refused.attribute, `${refused.message}.`);
      return;
    }
    const queryAttrs = tag.kind === 'filter' ? { table: attrs.table, by: attrs.dimension } : attrs;
    try {
      const table = written.get(name);
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === 'measures' }), queryAttrs);
      if (table) {
        checkQuery(name, table, spec);
      }
    }
    catch (exception) {
      error('static-data', offset, tagName, null, `${exception.message}.`);
    }
  }
  for (const { offset, message } of staticProblems) {
    error('static-data', offset, STATIC_TAG, null, message);
  }
  for (const name of written.keys()) {
    if (Object.hasOwn(sources, name) || (tables && Object.hasOwn(tables, name))) {
      warning('static-data', 0, STATIC_TAG, null, `<static-data name="${name}"> has the name of a table: the components read the rows of the page. Give it another name.`);
    }
  }

  // The views of the page, when the engine takes them: what can be said without reading their SQL
  for (const problem of viewProblems(views, { tables: engine?.views?.tables, maxViews: engine?.views?.max_views })) {
    error(problem.code, problem.offset, 'source-view', null, problem.message);
  }

  for (const [name, offsets] of Object.entries(open)) {
    for (const offset of offsets) {
      error('unclosed-tag', offset, name, null, `<${name}> is not closed: what follows ends up inside it and disappears. Add </${name}>.`);
    }
  }
  // Frozen figures: a filter would change nothing, and a reader would think it did
  if (frozenData || frozenOnly) {
    for (const { name, offset } of pageFilters) {
      error('frozen-filter', offset, name, null, FROZEN_FILTER);
    }
  }
    if (!components && !unknownTags) {
    warning('no-component', 0, null, null, `The document has no component. A dashboard is HTML with tags such as ${currentTags.slice(0, 3).map((current) => `<${current}>`).join(', ')}.`);
  }

  // The outputs (src/outputs/check.js): where their tags are, what they take, what each channel refuses or simplifies
  if (outputTags || /\sfor\s*=/i.test(text)) {
    for (const problem of checkOutputs(withViewDefaults(parseTree(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline) })) {
      if (problem.code === 'not-in-bundle') {
        continue;  // said once, where the tag is
      }
      const entry = { code: problem.code, line: lineOf(problem.offset), ...(problem.tag ? { tag: problem.tag } : {}), ...(problem.attribute ? { attribute: problem.attribute } : {}), message: problem.message, ...(problem.output ? { output: problem.output } : {}) };
      (problem.level === 'error' ? errors : warnings).push(entry);
    }
  }

  // The dashboard script (src/dashboard_script.js): what it is refused, read in its text. The code itself is run by the page
  // and by the outputs, which say what it gets wrong.
  if (!scripted && /<script/i.test(text)) {
    const root = scopeDocument(withViewDefaults(parseTree(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline) });
    const refused = frozenOnly ? readScript(root)?.node : null;
    if (refused) {
      error('frozen-script', refused.offset, 'script', null, FROZEN_SCRIPT);
    }
    for (const problem of refused ? [] : checkDashboardScript(root)) {
      error(problem.code, problem.offset, problem.tag, problem.attribute, problem.message);
    }
    for (const problem of checkOrdinaryScripts(root)) {
      warning(problem.code, problem.offset, problem.tag, null, problem.message);
    }
  }

  // <bi-markdown> and <bi-value> (src/markdown_check.js): where they are, and what the text holds
  if (/<bi-(markdown|value)(?![\w-])/i.test(text)) {
    for (const problem of checkMarkdown(parseTree(text), text, { manifest, figures })) {
      const { level, ...entry } = problem;
      (level === 'error' ? errors : warnings).push(entry);
    }
  }

  const byLine = (a, b) => a.line - b.line;
  errors.sort(byLine);
  warnings.sort(byLine);
  return { ok: errors.length === 0, errors, warnings };
}
