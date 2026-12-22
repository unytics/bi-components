// The static checks of the outputs of a document (the HTML alone): where the output tags are, their attributes,
// what their `include` selects, `for`, `attach`, the components a channel refuses or simplifies, the filters a static
// output cannot ask for. validateDashboard (src/validate.js) adds what this returns to its errors and warnings.
// The checks that need the answers (sizes, rows, points) are made by render (render.js).
//
// Each problem: { code, offset, tag, attribute?, message, output }. Pure module; python/src/bi_components/outputs/
// _check.py gives the same, message for message.
import { elements } from './tree.js';
import { parseSelectors } from './selector.js';
import { readOutputs, selection, selected, forElements, parseFor, blockedBy } from './select.js';
import {
  OUTPUT_TAGS, KINDS, FILE_KINDS, ONE_PER_DOCUMENT, KIND_LABELS, LIMITS, FILTER_TAGS, LAYOUT_VERDICTS, isChart, isData, isSlackChart, isTeamsChart,
  blockOf, definitionAt, problemsOfNode, scopeDocument, verdictOf, componentName, outputName,
} from './kinds.js';

export const PLACEHOLDERS = ['period', 'as_of', 'title'];
const TEMPLATE_ATTRIBUTES = ['subject', 'title', 'text', 'file-name', 'preheader'];
const PLACES = new Set(['#root', 'html', 'body', 'bi-dashboard']);
// The layout tags with a verdict: not a component of a card
const LAYOUT_TAGS = Object.keys(LAYOUT_VERDICTS);
const hasParts = (node) => Boolean(definitionAt(node)?.outputs?.parts);
const CHANNEL = { email: 'the email', teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat', xlsx: 'the Excel file', png: 'the PNG files' };

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    previous = current;
  }
  return previous[b.length];
}

// "#kpi" -> "#kpis" when an id of the document is that close
function closestId(text, ids) {
  if (!text.startsWith('#')) {
    return null;
  }
  const wanted = text.slice(1);
  let best = null;
  let distance = 3;
  for (const id of ids) {
    const found = editDistance(wanted, id);
    if (found < distance) {
      best = id;
      distance = found;
    }
  }
  return best === null ? null : `#${best}`;
}

// A figure written in a subject or a title: digits with a unit or a currency ("1.2 M€", "4 %", "$5k")
const LITERAL_FIGURE = /(?:[\u20ac$\u00a3]\s?\d)|(?:\d[\d.,\u00a0 ]*\s?(?:%|\u20ac|\$|\u00a3|k\u20ac|M\u20ac|\bk\b|\bM\b))/;

// The placeholders written in a text: { unknown: ['{date}'], text without placeholders }
export function placeholders(value) {
  const unknown = [];
  const rest = String(value ?? '').replace(/\{([^{}]*)\}/g, (whole, name) => {
    if (!PLACEHOLDERS.includes(name.trim())) {
      unknown.push(whole);
    }
    return ' ';
  });
  return { unknown, rest };
}

const isTimeZone = (zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  }
  catch {
    return false;
  }
};

const isHttpsLink = (value) => /^https:\/\/[^\s/@]+(\/[^\s]*)?$/i.test(String(value ?? '').trim());

// bundle, defined: the components of a bundle of your own, and of the scripts of the document (scopeDocument)
export function checkOutputs(root, { bundle = null, defined = null } = {}) {
  scopeDocument(root, { bundle, defined });
  const problems = [];
  const outputs = readOutputs(root);
  const add = (level, code, node, message, { attribute, output } = {}) => {
    problems.push({ level, code, offset: node?.offset ?? 0, tag: node?.tag ?? null, ...(attribute ? { attribute } : {}), message, ...(output ? { output } : {}) });
  };
  const ids = Array.from(elements(root)).map((node) => node.attrs.id).filter(Boolean);
  // A fragment: output tags and nothing else to select (an example of the reference). What include and attach
  // name is checked once the tags are in their document.
  const fragment = !Array.from(elements(root)).some((node) => !Object.hasOwn(OUTPUT_TAGS, node.tag) && !PLACES.has(node.tag) && node.tag !== 'head');

  // `for`: words that name no output of the document
  const declared = new Set(outputs.map((output) => output.kind));
  const outputIds = new Set(outputs.map((output) => output.id).filter(Boolean));
  for (const node of forElements(root)) {
    const { kinds, ids: forIds, unknown } = parseFor(node.attrs.for);
    for (const word of unknown) {
      add('warning', 'output-for-unknown', node, `for="${node.attrs.for}": "${word}" is not an output (${[...KINDS, 'dashboard'].join(', ')}, or the #id of one).`, { attribute: 'for' });
    }
    for (const kind of kinds.filter((kind) => kind !== 'dashboard' && !declared.has(kind))) {
      add('warning', 'output-for-unknown', node, `for="${node.attrs.for}": the document has no <output-${kind}>.`, { attribute: 'for' });
    }
    for (const id of forIds.filter((id) => !outputIds.has(id))) {
      add('warning', 'output-for-unknown', node, `for="${node.attrs.for}": no output has id="${id}".`, { attribute: 'for' });
    }
  }
  if (!outputs.length) {
    return problems;
  }

  // Where the tags are, how many, their ids
  const seenKinds = new Map();
  const seenIds = new Map();
  for (const output of outputs) {
    const { node, tag, kind } = output;
    if (!PLACES.has(node.parent?.tag)) {
      add('error', 'output-placement', node, `<${tag}> must be a direct child of the page (or of <bi-dashboard>), after the content: not inside <${node.parent.tag}>.`, { output: output.name });
    }
    if (node.children.some((child) => child.tag !== '#text' || child.text.trim())) {
      add('error', 'output-placement', node, `<${tag}> has no content: write <${tag} ...></${tag}>.`, { output: output.name });
    }
    if (ONE_PER_DOCUMENT.includes(kind) && seenKinds.has(kind)) {
      add('error', 'output-duplicate', node, `Two <${tag}>: one per document.`, { output: output.name });
    }
    seenKinds.set(kind, [...(seenKinds.get(kind) || []), output]);
    if (output.id) {
      if (seenIds.has(output.id)) {
        add('error', 'output-id', node, `id="${output.id}" is used by two outputs: each needs its own.`, { attribute: 'id', output: output.name });
      }
      seenIds.set(output.id, output);
    }
  }
  for (const kind of FILE_KINDS) {
    const many = seenKinds.get(kind) || [];
    if (many.length > 1) {
      for (const output of many.filter((one) => !one.id)) {
        add('error', 'output-id', output.node, `Two <${output.tag}> need an id each: id="..." names the file in attach and in for.`, { attribute: 'id', output: output.name });
      }
    }
  }

  // Attributes
  for (const output of outputs) {
    const { node, tag, kind, attrs } = output;
    const name = output.name;
    for (const attribute of TEMPLATE_ATTRIBUTES.filter((one) => Object.hasOwn(attrs, one))) {
      // Written by the dashboard script, from the answers
      if (node.scripted?.has(attribute)) {
        continue;
      }
      const { unknown, rest } = placeholders(attrs[attribute]);
      for (const word of unknown) {
        add('error', 'output-placeholder', node, `${attribute} of <${tag}>: ${word} is not a placeholder: write {period}, {as_of} or {title}.`, { attribute, output: name });
      }
      if (attribute !== 'file-name' && LITERAL_FIGURE.test(rest)) {
        add('warning', 'output-literal-figure', node, `${attribute} of <${tag}> writes a figure: the engine did not answer it, and it will not change. Use {period}, {as_of} or {title} there, and the figures in the content.`, { attribute, output: name });
      }
    }
    if (Object.hasOwn(attrs, 'link') && !isHttpsLink(attrs.link)) {
      add('error', 'output-attribute', node, `link of <${tag}> is an https address: link="https://example.com/dashboards/sales".`, { attribute: 'link', output: name });
    }
    if (Object.hasOwn(attrs, 'timezone') && !isTimeZone(attrs.timezone)) {
      add('error', 'output-attribute', node, `timezone="${attrs.timezone}" of <${tag}> is not a time zone: an IANA name such as Europe/Paris.`, { attribute: 'timezone', output: name });
    }
    if (Object.hasOwn(attrs, 'max-rows') && !/^[1-9]\d{0,5}$/.test(attrs['max-rows'].trim())) {
      add('error', 'output-attribute', node, `max-rows of <${tag}> is a number of rows: max-rows="20".`, { attribute: 'max-rows', output: name });
    }
    if (kind === 'png' && Object.hasOwn(attrs, 'width')) {
      const width = Number(attrs.width);
      if (!Number.isInteger(width) || width < LIMITS.pngMinWidth || width > LIMITS.pngMaxWidth) {
        add('error', 'output-attribute', node, `width of <${tag}> is a number of pixels from ${LIMITS.pngMinWidth} to ${LIMITS.pngMaxWidth}: width="1200".`, { attribute: 'width', output: name });
      }
    }
    if (kind === 'email' && Object.hasOwn(attrs, 'attach')) {
      const words = attrs.attach.split(/[\s,]+/).filter(Boolean);
      if (!words.length) {
        add('error', 'output-attach', node, `attach of <${tag}> is a list of ids of file outputs: attach="#data, #chart".`, { attribute: 'attach', output: name });
      }
      for (const word of words) {
        const target = word.startsWith('#') ? outputs.find((one) => one.id === word.slice(1)) : null;
        if (!word.startsWith('#')) {
          add('error', 'output-attach', node, `attach="${attrs.attach}": "${word}" is not an id. Give the id of an <output-xlsx> or an <output-png>: attach="#data".`, { attribute: 'attach', output: name });
        }
        else if (!target && !fragment) {
          add('error', 'output-attach', node, `attach="${attrs.attach}": no output has id="${word.slice(1)}".`, { attribute: 'attach', output: name });
        }
        else if (target && !FILE_KINDS.includes(target.kind)) {
          add('error', 'output-attach', node, `attach="${attrs.attach}": ${word} is an <${target.tag}>: only <output-xlsx> and <output-png> can be attached.`, { attribute: 'attach', output: name });
        }
      }
    }
  }

  // Filters a static output cannot freeze: required, with no default
  for (const node of elements(root)) {
    if (FILTER_TAGS.includes(node.tag) && Object.hasOwn(node.attrs, 'required') && node.attrs.required !== 'false' && !(node.attrs.default || '').trim()) {
      const what = node.tag === 'period-filter' ? 'a period' : 'a value';
      add('error', 'output-required-filter', node, `${componentName(node)} is required and has no default: a static output cannot ask for ${what}. Give it a default.`, { attribute: 'default', output: outputs.map(outputName).join(', ') });
    }
  }

  // What each output takes
  for (const output of outputs) {
    const { node: outputNode, tag, kind } = output;
    const name = output.name;
    const channel = CHANNEL[kind];
    const { nodes, problems: chosen } = selection(root, output);
    for (const problem of chosen) {
      if (problem.code === 'output-selector') {
        add('error', 'output-selector', outputNode, `include of <${tag}>: "${problem.selector}": ${problem.reason}. A selector is a type, #id, .class, [attr] or [attr="value"], or several separated by spaces (#detail bar-chart).`, { attribute: 'include', output: name });
      }
      else if (problem.code === 'output-selector-empty') {
        if (fragment) {
          continue;
        }
        const suggestion = closestId(problem.selector, ids);
        add('error', 'output-selector-empty', outputNode, `include of <${tag}>: "${problem.selector}" matches nothing in the document${suggestion ? ` (did you mean "${suggestion}"?)` : ''}.`, { attribute: 'include', output: name });
      }
      else {
        const words = parseFor(problem.blocker.attrs.for);
        const what = [...words.kinds, ...words.ids.map((id) => `#${id}`)].join(', ') || 'no output';
        add('error', 'output-for-conflict', outputNode, `include of <${tag}>: "${problem.selector}" is for ${what} only (for="${problem.blocker.attrs.for}" on ${componentName(problem.blocker)}): take it out of include, or add ${kind} to its for.`, { attribute: 'include', output: name });
      }
    }
    const named = new Set(nodes);
    let charts = 0;
    let slackCharts = 0;
    let teamsCharts = 0;
    let components = 0;
    for (const node of selected(nodes, output)) {
      if (node.unavailable) {
        add('error', 'not-in-bundle', node, `${componentName(node)} is not available in this bundle: no output draws it.`, { output: name });
        continue;
      }
      const verdict = verdictOf(node, kind);
      if (!verdict) {
        continue;
      }
      // An output of PNG files takes the charts of what it selects, and says nothing of the rest
      if (kind === 'png' && verdict.level === 'refused' && !named.has(node)) {
        continue;
      }
      if (verdict.level === 'refused') {
        add('error', 'output-refused', node, `${componentName(node)} ${verdict.reason}.`, { output: name });
        continue;
      }
      if (verdict.level === 'simplified') {
        add('warning', 'output-simplified', node, `${componentName(node)} ${verdict.reason}.`, { output: name });
      }
      // A chart, or a component drawn as charts (its parts)
      if (isChart(node) || hasParts(node)) {
        charts += 1;
      }
      // A component of the card: not a layout, not a figure in a text
      if (isData(node) ? blockOf(node) !== 'value' : !LAYOUT_TAGS.includes(node.tag)) {
        components += 1;
      }
      // What no static output can draw (outputs.problems of its definition)
      for (const problem of problemsOfNode(node)) {
        add('error', 'output-refused', node, `${componentName(node)} ${problem.reason.replaceAll('{channel}', channel)}.`, { attribute: problem.attribute, output: name });
      }
      if (kind === 'slack' && isSlackChart(node)) {
        slackCharts += 1;
        // One the dashboard script added is drawn as a table (slack.js): `include` cannot name it before it exists
        if (slackCharts > LIMITS.slackCharts && node.answer) {
          add('warning', 'output-limit', node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message: this one is a table there.`, { output: name });
        }
        else if (slackCharts > LIMITS.slackCharts) {
          add('error', 'output-limit', node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message. Take this one out of include of <${tag}>: its link "Open the dashboard" leads to it.`, { output: name });
        }
      }
      if (kind === 'teams' && isTeamsChart(node)) {
        teamsCharts += 1;
      }
    }
    if (kind === 'png' && !charts && !fragment) {
      add('error', 'output-refused', outputNode, `<${tag}> draws charts, and its selection has none: include a chart (include="#countries").`, { attribute: 'include', output: name });
    }
    if (kind === 'teams' && components > LIMITS.teamsComponents) {
      add('warning', 'output-limit', outputNode, `<${tag}> takes ${components} components: a Teams card reads best with ${LIMITS.teamsComponents} at most, and holds 28 KB.`, { output: name });
    }
    if (kind === 'slack' && slackCharts) {
      add('warning', 'output-experimental', outputNode, 'Slack charts (data_visualization) are experimental: their blocks follow the documentation, their rendering is not verified yet.', { output: name });
    }
    if (kind === 'teams' && teamsCharts) {
      add('warning', 'output-experimental', outputNode, 'Teams charts on mobile are experimental: their rendering in the iOS and Android apps is not verified yet; each has a text fallback.', { output: name });
    }
  }
  return problems;
}

// The outputs of a document by kind, for the tab bar: [{ kind, id, name, label }] in the order of KINDS, then of the page
export function outputTabs(root) {
  const outputs = readOutputs(root);
  const counts = {};
  for (const output of outputs) {
    counts[output.kind] = (counts[output.kind] || 0) + 1;
  }
  return KINDS.flatMap((kind) => outputs.filter((output) => output.kind === kind))
    .map((output) => ({ ...output, label: counts[output.kind] > 1 && output.id ? `${KIND_LABELS[output.kind]} · ${output.id}` : KIND_LABELS[output.kind] }));
}

export { OUTPUT_TAGS, blockedBy, parseSelectors };
