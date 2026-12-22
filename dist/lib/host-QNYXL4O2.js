import {
  MANIFEST,
  SHARED_ATTRIBUTES,
  bundleManifest
} from "./host-E5UH7JOA.js";

// src/validate.js
import { OLD_DEFINITION, definitionBlocks, oldDefinitions, readBlock } from "../../src/definition_blocks.js";
import { decodeEntities } from "../../src/entities.js";
import { viewReference } from "../../src/view.js";
import { withViewDefaults } from "../../src/outputs/view_defaults.js";
import { RULE_LEVELS, WIDTH_UNITS, NAMED_FORMATS, currencyProblem, figureFormat, isNumberFormat, isPattern, parseFormat } from "../../src/format.js";
import { isStateResult } from "../../src/state_results.js";
import { STATIC_NAME, STATIC_TAG as STATIC_TAG2, attributeProblem, checkQuery, readRows } from "../../src/static_data.js";
import { isSafeLink, linkNames, pickColumns } from "../../src/components/table_helpers.js";
import { COMPARISONS, COMPARISON_NAME, buildQuerySpec, splitAlias, splitList, parseSort } from "../../src/query_spec.js";
import { COMPARISON_METHODS } from "../../src/connectors/comparisons.js";
import { PRESETS, isPeriodDefault, isPreset } from "../../src/periods.js";
import { capabilitiesDictionary, checkCapabilities } from "../../src/capabilities.js";
import { checkTableSpec, validateExpression, validateTableSpec } from "../../src/connectors/sql_compiler.js";
import { checkSeriesOptions, parseAnnotations, parseAxis, parseColors, parseReferences } from "../../src/components/series.js";
import { chartQuery } from "../../src/components/chart_shapes.js";
import { brokenRule } from "../../src/checks.js";
import { definitionOf as definitionOf2 } from "../../src/registry.js";
import { extractViews, viewProblems } from "../../src/views.js";
import { isPageTag } from "../../src/page_tags.js";

// src/outputs/check.js
import { elements as elements3 } from "../../src/outputs/tree.js";
import { parseSelectors as parseSelectors2 } from "../../src/outputs/selector.js";

// src/outputs/select.js
import { elements as elements2, ancestors } from "../../src/outputs/tree.js";
import { parseSelectors, matches } from "../../src/outputs/selector.js";

// src/outputs/kinds.js
import { definitionOf, definitions } from "../../src/registry.js";
import { KINDS, channelVerdicts, isKeyFigure, problemsOf, verdictsOf } from "../../src/verdicts.js";
import { STATIC_TAG } from "../../src/static_data.js";
import { elements } from "../../src/outputs/tree.js";
var OUTPUT_TAGS = Object.freeze({
  "output-email": "email",
  "output-teams": "teams",
  "output-slack": "slack",
  "output-google-chat": "google_chat",
  "output-xlsx": "xlsx",
  "output-png": "png"
});
var FILE_KINDS = ["xlsx", "png"];
var ONE_PER_DOCUMENT = ["email", "teams", "slack", "google_chat"];
var KIND_LABELS = Object.freeze({ dashboard: "Dashboard", email: "Email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "Excel", png: "PNG" });
var FOR_WORDS = ["dashboard", ...KINDS];
var DEFAULT_ROWS = Object.freeze({ email: 25, teams: 10, slack: 20, google_chat: 10 });
var CHANNEL_ROWS = Object.freeze({ email: 500, teams: 50, slack: 100, google_chat: 50 });
var LIMITS = Object.freeze({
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
  slackTableCharacters: 1e4,
  slackText: 3e3,
  slackFields: 10,
  googleChatBytes: 32e3,
  googleChatWidgets: 100,
  googleChatGridColumns: 3,
  googleChatBars: 10,
  pngMinWidth: 300,
  pngMaxWidth: 2e3,
  graphAttachment: 3 * 1024 * 1024
});
function isContent(node) {
  const tag = node.tag;
  return tag !== "#text" && tag !== "#root" && !Object.hasOwn(OUTPUT_TAGS, tag) && !tag.startsWith("source-") && !["script", "style", "template", "url-state", "head", "meta", "link", "title", "noscript", "example-bar", STATIC_TAG].includes(tag);
}
var FILTER_TAGS = ["period-filter", "value-filter", "option-filter"];
var DATA_KINDS = ["chart", "value", "table", "explore"];
function scopeDocument(root, { bundle = null, defined = null } = {}) {
  if (root.scoped) {
    return root;
  }
  const absent = new Set(bundle?.absent || []);
  const nodes = Array.from(elements(root));
  const own = defined ? defined(nodes) : /* @__PURE__ */ new Map();
  for (const node of nodes) {
    if (own.has(node.tag)) {
      node.definition = own.get(node.tag);
    } else if (absent.has(node.tag)) {
      node.definition = null;
      node.unavailable = true;
    }
  }
  root.scoped = true;
  return root;
}
var definitionAt = (node) => typeof node === "string" ? definitionOf(node) : node.definition !== void 0 ? node.definition : definitionOf(node.tag);
var kindOf = (node) => definitionAt(node)?.manifest.kind ?? null;
var isChart = (node) => kindOf(node) === "chart";
var isData = (node) => DATA_KINDS.includes(kindOf(node));
function blockOf(node) {
  const definition = definitionAt(node);
  return definition ? definition.outputs?.block ?? (isKeyFigure(definition) ? "kpi" : null) : null;
}
var NATIVE_SHAPES = ["bars", "lines", "areas", "pie", "doughnut", "bins", "horizontal-bars"];
var shapeOf = (node) => definitionAt(node)?.outputs?.shape ?? null;
var drawsNatively = (node) => NATIVE_SHAPES.includes(shapeOf(node));
var isSlackChart = drawsNatively;
var isTeamsChart = drawsNatively;
var LAYOUT_VERDICTS = {
  "tab-group": {
    email: { simplified: "is drawn as stacked sections in the email" },
    slack: { simplified: "is drawn as stacked sections in Slack" },
    "*": "pass"
  },
  // Commentary: its text in every message, its values only in the file
  "bi-markdown": {
    "*": "pass",
    xlsx: { simplified: 'leaves its text out of the file: its values are in "Key figures"' },
    png: { refused: "is not a chart: <output-png> draws charts only" }
  }
};
function entriesOf(node) {
  const definition = definitionAt(node);
  if (definition) {
    return channelVerdicts(definition);
  }
  return Object.hasOwn(LAYOUT_VERDICTS, node.tag) ? LAYOUT_VERDICTS[node.tag] : null;
}
function verdictOf(node, kind) {
  const entries = entriesOf(node);
  return entries ? verdictsOf(entries, node.attrs || {})[kind] : null;
}
function problemsOfNode(node) {
  return problemsOf(definitionAt(node)?.outputs?.problems, node.attrs || {});
}
function componentName(node) {
  return node.attrs?.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`;
}
var outputName = (output) => output.id || output.kind;

// src/outputs/select.js
function readOutputs(root) {
  const outputs = [];
  for (const node of elements2(root)) {
    if (Object.hasOwn(OUTPUT_TAGS, node.tag)) {
      const id = (node.attrs.id || "").trim() || null;
      outputs.push({ node, tag: node.tag, kind: OUTPUT_TAGS[node.tag], id, attrs: node.attrs, name: id || OUTPUT_TAGS[node.tag] });
    }
  }
  return outputs;
}
function parseFor(value) {
  const words = String(value ?? "").split(/[\s,]+/).filter(Boolean);
  return {
    kinds: words.filter((word) => FOR_WORDS.includes(word.toLowerCase())).map((word) => word.toLowerCase()),
    ids: words.filter((word) => word.startsWith("#") && word.length > 1).map((word) => word.slice(1)),
    unknown: words.filter((word) => !FOR_WORDS.includes(word.toLowerCase()) && !(word.startsWith("#") && word.length > 1))
  };
}
var takesFor = (node) => node.tag !== "label" && node.tag !== "output" && Object.hasOwn(node.attrs || {}, "for");
function blockedBy(node, output) {
  for (const element of [node, ...ancestors(node)]) {
    if (takesFor(element)) {
      const { kinds, ids } = parseFor(element.attrs.for);
      if (!kinds.includes(output.kind) && !(output.id && ids.includes(output.id))) {
        return element;
      }
    }
  }
  return null;
}
var allowedIn = (node, output) => !node.hidden && !blockedBy(node, output);
function forElements(root) {
  return Array.from(elements2(root)).filter(takesFor);
}
var WRAPPERS = /* @__PURE__ */ new Set(["html", "body", "bi-dashboard"]);
function topContent(root) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.tag === "#text") {
        if (child.text.trim() && node !== root) {
          out.push(child);
        }
      } else if (WRAPPERS.has(child.tag)) {
        walk(child);
      } else if (isContent(child)) {
        out.push(child);
      }
    }
  };
  walk(root);
  return out;
}
var hidden = (node) => [...ancestors(node)].some((parent) => !isContent(parent) && !WRAPPERS.has(parent.tag));
function selection(root, output) {
  const include = output.attrs.include;
  const problems = [];
  if (include === void 0) {
    return { nodes: topContent(root).filter((node) => node.tag === "#text" || allowedIn(node, output)), problems };
  }
  const { selectors, error } = parseSelectors(include);
  if (error) {
    problems.push({ code: "output-selector", selector: error.text, reason: error.reason });
    return { nodes: [], problems };
  }
  const candidates = Array.from(elements2(root)).filter((node) => isContent(node) && !WRAPPERS.has(node.tag) && !hidden(node));
  const chosen = /* @__PURE__ */ new Set();
  for (const selector of selectors) {
    const found = candidates.filter((node) => matches(node, selector));
    if (!found.length) {
      problems.push({ code: "output-selector-empty", selector: selector.text });
      continue;
    }
    for (const node of found) {
      const blocker = blockedBy(node, output);
      if (blocker) {
        problems.push({ code: "output-for-conflict", selector: selector.text, node, blocker });
      } else {
        chosen.add(node);
      }
    }
  }
  const nodes = candidates.filter((node) => chosen.has(node) && ![...ancestors(node)].some((parent) => chosen.has(parent)));
  return { nodes, problems };
}
function* selected(nodes, output) {
  for (const node of nodes) {
    if (node.tag === "#text" || !allowedIn(node, output)) {
      continue;
    }
    yield node;
    for (const child of elements2(node)) {
      if (isContent(child) && allowedIn(child, output) && ![...ancestors(child)].some((parent) => parent !== node && !isContent(parent))) {
        yield child;
      }
    }
  }
}

// src/outputs/check.js
var PLACEHOLDERS = ["period", "as_of", "title"];
var TEMPLATE_ATTRIBUTES = ["subject", "title", "text", "file-name", "preheader"];
var PLACES = /* @__PURE__ */ new Set(["#root", "html", "body", "bi-dashboard"]);
var LAYOUT_TAGS = Object.keys(LAYOUT_VERDICTS);
var hasParts = (node) => Boolean(definitionAt(node)?.outputs?.parts);
var CHANNEL = { email: "the email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "the Excel file", png: "the PNG files" };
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
function closestId(text, ids) {
  if (!text.startsWith("#")) {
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
var LITERAL_FIGURE = /(?:[\u20ac$\u00a3]\s?\d)|(?:\d[\d.,\u00a0 ]*\s?(?:%|\u20ac|\$|\u00a3|k\u20ac|M\u20ac|\bk\b|\bM\b))/;
function placeholders(value) {
  const unknown = [];
  const rest = String(value ?? "").replace(/\{([^{}]*)\}/g, (whole, name) => {
    if (!PLACEHOLDERS.includes(name.trim())) {
      unknown.push(whole);
    }
    return " ";
  });
  return { unknown, rest };
}
var isTimeZone = (zone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
var isHttpsLink = (value) => /^https:\/\/[^\s/@]+(\/[^\s]*)?$/i.test(String(value ?? "").trim());
function checkOutputs(root, { bundle = null, defined = null } = {}) {
  scopeDocument(root, { bundle, defined });
  const problems = [];
  const outputs = readOutputs(root);
  const add = (level, code, node, message, { attribute, output } = {}) => {
    problems.push({ level, code, offset: node?.offset ?? 0, tag: node?.tag ?? null, ...attribute ? { attribute } : {}, message, ...output ? { output } : {} });
  };
  const ids = Array.from(elements3(root)).map((node) => node.attrs.id).filter(Boolean);
  const fragment = !Array.from(elements3(root)).some((node) => !Object.hasOwn(OUTPUT_TAGS, node.tag) && !PLACES.has(node.tag) && node.tag !== "head");
  const declared = new Set(outputs.map((output) => output.kind));
  const outputIds = new Set(outputs.map((output) => output.id).filter(Boolean));
  for (const node of forElements(root)) {
    const { kinds, ids: forIds, unknown } = parseFor(node.attrs.for);
    for (const word of unknown) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": "${word}" is not an output (${[...KINDS, "dashboard"].join(", ")}, or the #id of one).`, { attribute: "for" });
    }
    for (const kind of kinds.filter((kind2) => kind2 !== "dashboard" && !declared.has(kind2))) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": the document has no <output-${kind}>.`, { attribute: "for" });
    }
    for (const id of forIds.filter((id2) => !outputIds.has(id2))) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": no output has id="${id}".`, { attribute: "for" });
    }
  }
  if (!outputs.length) {
    return problems;
  }
  const seenKinds = /* @__PURE__ */ new Map();
  const seenIds = /* @__PURE__ */ new Map();
  for (const output of outputs) {
    const { node, tag, kind } = output;
    if (!PLACES.has(node.parent?.tag)) {
      add("error", "output-placement", node, `<${tag}> must be a direct child of the page (or of <bi-dashboard>), after the content: not inside <${node.parent.tag}>.`, { output: output.name });
    }
    if (node.children.some((child) => child.tag !== "#text" || child.text.trim())) {
      add("error", "output-placement", node, `<${tag}> has no content: write <${tag} ...></${tag}>.`, { output: output.name });
    }
    if (ONE_PER_DOCUMENT.includes(kind) && seenKinds.has(kind)) {
      add("error", "output-duplicate", node, `Two <${tag}>: one per document.`, { output: output.name });
    }
    seenKinds.set(kind, [...seenKinds.get(kind) || [], output]);
    if (output.id) {
      if (seenIds.has(output.id)) {
        add("error", "output-id", node, `id="${output.id}" is used by two outputs: each needs its own.`, { attribute: "id", output: output.name });
      }
      seenIds.set(output.id, output);
    }
  }
  for (const kind of FILE_KINDS) {
    const many = seenKinds.get(kind) || [];
    if (many.length > 1) {
      for (const output of many.filter((one) => !one.id)) {
        add("error", "output-id", output.node, `Two <${output.tag}> need an id each: id="..." names the file in attach and in for.`, { attribute: "id", output: output.name });
      }
    }
  }
  for (const output of outputs) {
    const { node, tag, kind, attrs } = output;
    const name = output.name;
    for (const attribute of TEMPLATE_ATTRIBUTES.filter((one) => Object.hasOwn(attrs, one))) {
      if (node.scripted?.has(attribute)) {
        continue;
      }
      const { unknown, rest } = placeholders(attrs[attribute]);
      for (const word of unknown) {
        add("error", "output-placeholder", node, `${attribute} of <${tag}>: ${word} is not a placeholder: write {period}, {as_of} or {title}.`, { attribute, output: name });
      }
      if (attribute !== "file-name" && LITERAL_FIGURE.test(rest)) {
        add("warning", "output-literal-figure", node, `${attribute} of <${tag}> writes a figure: the engine did not answer it, and it will not change. Use {period}, {as_of} or {title} there, and the figures in the content.`, { attribute, output: name });
      }
    }
    if (Object.hasOwn(attrs, "link") && !isHttpsLink(attrs.link)) {
      add("error", "output-attribute", node, `link of <${tag}> is an https address: link="https://example.com/dashboards/sales".`, { attribute: "link", output: name });
    }
    if (Object.hasOwn(attrs, "timezone") && !isTimeZone(attrs.timezone)) {
      add("error", "output-attribute", node, `timezone="${attrs.timezone}" of <${tag}> is not a time zone: an IANA name such as Europe/Paris.`, { attribute: "timezone", output: name });
    }
    if (Object.hasOwn(attrs, "max-rows") && !/^[1-9]\d{0,5}$/.test(attrs["max-rows"].trim())) {
      add("error", "output-attribute", node, `max-rows of <${tag}> is a number of rows: max-rows="20".`, { attribute: "max-rows", output: name });
    }
    if (kind === "png" && Object.hasOwn(attrs, "width")) {
      const width = Number(attrs.width);
      if (!Number.isInteger(width) || width < LIMITS.pngMinWidth || width > LIMITS.pngMaxWidth) {
        add("error", "output-attribute", node, `width of <${tag}> is a number of pixels from ${LIMITS.pngMinWidth} to ${LIMITS.pngMaxWidth}: width="1200".`, { attribute: "width", output: name });
      }
    }
    if (kind === "email" && Object.hasOwn(attrs, "attach")) {
      const words = attrs.attach.split(/[\s,]+/).filter(Boolean);
      if (!words.length) {
        add("error", "output-attach", node, `attach of <${tag}> is a list of ids of file outputs: attach="#data, #chart".`, { attribute: "attach", output: name });
      }
      for (const word of words) {
        const target = word.startsWith("#") ? outputs.find((one) => one.id === word.slice(1)) : null;
        if (!word.startsWith("#")) {
          add("error", "output-attach", node, `attach="${attrs.attach}": "${word}" is not an id. Give the id of an <output-xlsx> or an <output-png>: attach="#data".`, { attribute: "attach", output: name });
        } else if (!target && !fragment) {
          add("error", "output-attach", node, `attach="${attrs.attach}": no output has id="${word.slice(1)}".`, { attribute: "attach", output: name });
        } else if (target && !FILE_KINDS.includes(target.kind)) {
          add("error", "output-attach", node, `attach="${attrs.attach}": ${word} is an <${target.tag}>: only <output-xlsx> and <output-png> can be attached.`, { attribute: "attach", output: name });
        }
      }
    }
  }
  for (const node of elements3(root)) {
    if (FILTER_TAGS.includes(node.tag) && Object.hasOwn(node.attrs, "required") && node.attrs.required !== "false" && !(node.attrs.default || "").trim()) {
      const what = node.tag === "period-filter" ? "a period" : "a value";
      add("error", "output-required-filter", node, `${componentName(node)} is required and has no default: a static output cannot ask for ${what}. Give it a default.`, { attribute: "default", output: outputs.map(outputName).join(", ") });
    }
  }
  for (const output of outputs) {
    const { node: outputNode, tag, kind } = output;
    const name = output.name;
    const channel = CHANNEL[kind];
    const { nodes, problems: chosen } = selection(root, output);
    for (const problem of chosen) {
      if (problem.code === "output-selector") {
        add("error", "output-selector", outputNode, `include of <${tag}>: "${problem.selector}": ${problem.reason}. A selector is a type, #id, .class, [attr] or [attr="value"], or several separated by spaces (#detail bar-chart).`, { attribute: "include", output: name });
      } else if (problem.code === "output-selector-empty") {
        if (fragment) {
          continue;
        }
        const suggestion = closestId(problem.selector, ids);
        add("error", "output-selector-empty", outputNode, `include of <${tag}>: "${problem.selector}" matches nothing in the document${suggestion ? ` (did you mean "${suggestion}"?)` : ""}.`, { attribute: "include", output: name });
      } else {
        const words = parseFor(problem.blocker.attrs.for);
        const what = [...words.kinds, ...words.ids.map((id) => `#${id}`)].join(", ") || "no output";
        add("error", "output-for-conflict", outputNode, `include of <${tag}>: "${problem.selector}" is for ${what} only (for="${problem.blocker.attrs.for}" on ${componentName(problem.blocker)}): take it out of include, or add ${kind} to its for.`, { attribute: "include", output: name });
      }
    }
    const named = new Set(nodes);
    let charts = 0;
    let slackCharts = 0;
    let teamsCharts = 0;
    let components = 0;
    for (const node of selected(nodes, output)) {
      if (node.unavailable) {
        add("error", "not-in-bundle", node, `${componentName(node)} is not available in this bundle: no output draws it.`, { output: name });
        continue;
      }
      const verdict = verdictOf(node, kind);
      if (!verdict) {
        continue;
      }
      if (kind === "png" && verdict.level === "refused" && !named.has(node)) {
        continue;
      }
      if (verdict.level === "refused") {
        add("error", "output-refused", node, `${componentName(node)} ${verdict.reason}.`, { output: name });
        continue;
      }
      if (verdict.level === "simplified") {
        add("warning", "output-simplified", node, `${componentName(node)} ${verdict.reason}.`, { output: name });
      }
      if (isChart(node) || hasParts(node)) {
        charts += 1;
      }
      if (isData(node) ? blockOf(node) !== "value" : !LAYOUT_TAGS.includes(node.tag)) {
        components += 1;
      }
      for (const problem of problemsOfNode(node)) {
        add("error", "output-refused", node, `${componentName(node)} ${problem.reason.replaceAll("{channel}", channel)}.`, { attribute: problem.attribute, output: name });
      }
      if (kind === "slack" && isSlackChart(node)) {
        slackCharts += 1;
        if (slackCharts > LIMITS.slackCharts && node.added) {
          add("warning", "output-limit", node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message: this one is a table there.`, { output: name });
        } else if (slackCharts > LIMITS.slackCharts) {
          add("error", "output-limit", node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message. Take this one out of include of <${tag}>: its link "Open the dashboard" leads to it.`, { output: name });
        }
      }
      if (kind === "teams" && isTeamsChart(node)) {
        teamsCharts += 1;
      }
    }
    if (kind === "png" && !charts && !fragment) {
      add("error", "output-refused", outputNode, `<${tag}> draws charts, and its selection has none: include a chart (include="#countries").`, { attribute: "include", output: name });
    }
    if (kind === "teams" && components > LIMITS.teamsComponents) {
      add("warning", "output-limit", outputNode, `<${tag}> takes ${components} components: a Teams card reads best with ${LIMITS.teamsComponents} at most, and holds 28 KB.`, { output: name });
    }
    if (kind === "slack" && slackCharts) {
      add("warning", "output-experimental", outputNode, "Slack charts (data_visualization) are experimental: their blocks follow the documentation, their rendering is not verified yet.", { output: name });
    }
    if (kind === "teams" && teamsCharts) {
      add("warning", "output-experimental", outputNode, "Teams charts on mobile are experimental: their rendering in the iOS and Android apps is not verified yet; each has a text fallback.", { output: name });
    }
  }
  return problems;
}

// src/validate.js
import { definedBy } from "../../src/outputs/scope.js";
import { elements as elements4, parseTree } from "../../src/outputs/tree.js";
import { checkDashboardScript, checkOrdinaryScripts, readScript } from "../../src/dashboard_script.js";
import { checkMarkdown } from "../../src/markdown_check.js";
import { variationError } from "../../src/answer.js";
var SETUPS = ["page", "backend", "sandbox"];
var MODE_NAMES = { semantic: "named measures", table: "SQL expressions", named: "named queries" };
var listModes = (modes) => modes.length ? modes.map((mode) => MODE_NAMES[mode]).join(", ") : "no query";
var ALWAYS_ACCEPTED = /^(data-|aria-|param-)|^(class|style|id|hidden|slot|role|tabindex|for)$/;
var RESOURCES = { script: "src", link: "href", img: "src", iframe: "src" };
var LOCAL_ADDRESS = /^(data:|blob:|about:|#|javascript:)/i;
var RAW_TEXT = ["script", "style"];
var VOID = ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"];
var DATA_KINDS2 = ["chart", "value", "table", "explore"];
var PAGE_FILTERS = ["period-filter", "value-filter", "option-filter"];
var FROZEN_FILTER = 'Frozen figures (table="q_\u2026") cannot be filtered: remove the filters, or make a live dashboard / artifact to explore.';
var FROZEN_SCRIPT = 'A visual of the conversation has no <script type="dashboard">: its figures never change, and it asks no query. Write the texts from the results of query_data; a script is for an artifact.';
var NOT_FROZEN = (name) => `<${name}> reads no result of query_data: here every component draws one. Call query_data, then cite its name: table="q_...". A live dashboard (named measures, filters) is an artifact.`;
var ROW = "bi-row";
var OLD_CLASSES = { "bic-row": "bi-row", "bic-dashboard": "bi-dashboard" };
var oldClasses = (attributes) => {
  const value = attributes.find((attribute) => attribute.name === "class")?.value || "";
  return value.split(/\s+/).filter((word) => Object.hasOwn(OLD_CLASSES, word));
};
var NOT_CUSTOM = ["annotation-xml", "color-profile", "font-face", "font-face-src", "font-face-uri", "font-face-format", "font-face-name", "missing-glyph"];
var RENAMED_TAGS = {
  "ui-filter": '<value-filter dimension="..."> for a dimension, <option-filter option="..."> for an option of the page',
  "date-range-filter": "<period-filter>",
  "simple-value": "<bi-value>",
  "tables-list-chart": "<tables-list>",
  "table-description-chart": "<table-columns>"
};
var RENAMED_ATTRIBUTES = {
  measures: 'measure="a, b"',
  formats: 'format="revenue:eur"',
  lines: 'format="measure:line"',
  "right-axis": 'format="measure:right"',
  "reference-line": 'reference="100000:Target"',
  "reference-label": 'reference="100000:Target"',
  "target-label": 'target="1200000:Budget"',
  granularity: 'time="month"',
  "sparkline-granularity": 'sparkline="month"',
  "sparkline-by": 'sparkline="month"',
  "time-by": 'time="month"',
  time_by: 'time="month"',
  options: 'choices="..."'
};
var V1_TAGS = {
  "table-chart": "<data-table>",
  "date-range-picker": "<period-filter>",
  "generic-chart": "<bar-chart>, <line-chart>, <pie-chart> or <doughnut-chart>",
  "unytics-app": '<source-table name="..." url="..."> for each table'
};
var V1_ATTRIBUTES = {
  value: 'measure="..."',
  breakdown_by: 'breakdown-by="..."',
  breakdown_limit: 'breakdown-limit="..."',
  sort_by: 'sort-by="revenue desc"',
  order_by: 'sort-by="revenue desc"',
  "order-by": 'sort-by="revenue desc"',
  "sort-asc": 'sort-by="revenue asc"',
  sort_asc: 'sort-by="revenue asc"',
  date_column: 'date-column="..."',
  style_value: null
};
var REMOVED_VALUES = {
  time: { auto: "time alone, which follows the date_granularity option of the page" },
  compare: { auto: "compare alone, which follows the period_comparison_method option of the page" },
  sparkline: { auto: "sparkline alone, which follows the date_granularity option of the page" }
};
var NO_AXIS = { level: "warning", instead: "a pie has no axis, so it did nothing. Remove it" };
var setFromScript = (attribute, instead) => ({ level: "error", instead: `write ${instead}, or set ${attribute} from a script of the page (element.setAttribute('${attribute}', value)): the component queries again` });
var REMOVED_ATTRIBUTES = {
  "*": {
    "measure-option": setFromScript("measure", 'measure="..."'),
    "by-option": setFromScript("by", "one chart per dimension"),
    "breakdown-by-option": setFromScript("breakdown-by", "one chart per dimension")
  },
  chart: { "hide-axis-names": { level: "warning", instead: "the chart shows the names of its axes. Remove it" } },
  "pie-chart": { "hide-axis-names": NO_AXIS },
  "doughnut-chart": { "hide-axis-names": NO_AXIS }
};
var removedAttribute = (tag, attribute, definition) => [tag, ...definition.kind === "chart" ? ["chart"] : [], ...definition.attributes.measure ? ["*"] : []].map((key) => Object.hasOwn(REMOVED_ATTRIBUTES, key) && Object.hasOwn(REMOVED_ATTRIBUTES[key], attribute) ? REMOVED_ATTRIBUTES[key][attribute] : null).find(Boolean) ?? null;
var STANDS_FOR = { measures: "measure", value: "measure", "measure-option": "measure" };
var REMOVED_TAGS = {
  "inline-value": "<bi-value>, the same value, which also takes compare and show"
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
var CHART_SETTINGS = {
  axis: parseAxis,
  colors: parseColors,
  annotations: parseAnnotations,
  reference: (value) => checkSeriesOptions({ references: parseReferences(value) })
};
var TAG = /<(\/?)([A-Za-z][^\s/>]*)/y;
var ATTRIBUTE = /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
function scanHtml(html, { rawText = [], count = [] } = {}) {
  const text = String(html ?? "");
  const wanted = (name) => name.includes("-") && !NOT_CUSTOM.includes(name) || Object.hasOwn(RESOURCES, name);
  const tags = [];
  const stack = [];
  let position = 0;
  while (position < text.length) {
    const start = text.indexOf("<", position);
    if (start === -1) {
      break;
    }
    if (text.startsWith("<!--", start)) {
      const end = text.indexOf("-->", start + 2);
      position = end === -1 ? text.length : end + 3;
      continue;
    }
    TAG.lastIndex = start;
    const match = TAG.exec(text);
    if (!match) {
      position = start + 1;
      continue;
    }
    const name = match[2].toLowerCase();
    position = TAG.lastIndex;
    if (match[1]) {
      const end = text.indexOf(">", position);
      position = end === -1 ? text.length : end + 1;
      const index = stack.map((element) => element.name).lastIndexOf(name);
      const closed = index === -1 ? null : stack[index];
      stack.length = index === -1 ? stack.length : index;
      if (wanted(name)) {
        tags.push({ type: "close", name, offset: start, ...closed && count.includes(name) ? { children: closed.children } : {} });
      }
      continue;
    }
    const attributes = [];
    let selfClosed = false;
    while (position < text.length) {
      const char = text[position];
      if (char === ">") {
        position += 1;
        break;
      }
      if (char === "/" && text[position + 1] === ">") {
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
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? null;
      attributes.push({ name: attribute[1].toLowerCase(), value: value === null ? null : decodeEntities(value), offset: position });
      position = ATTRIBUTE.lastIndex;
    }
    if (wanted(name) || oldClasses(attributes).length) {
      tags.push({ type: "open", name, offset: start, selfClosed, attributes });
    }
    if (stack.length && count.includes(stack[stack.length - 1].name)) {
      stack[stack.length - 1].children += 1;
    }
    if (!selfClosed && !VOID.includes(name)) {
      stack.push({ name, children: 0 });
    }
    if (!selfClosed && (RAW_TEXT.includes(name) || rawText.includes(name))) {
      const closing = new RegExp(`</${name}(?![\\w-])`, "ig");
      closing.lastIndex = position;
      const end = closing.exec(text);
      position = end ? end.index : text.length;
    }
  }
  return tags;
}
function editDistance2(a, b) {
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
function closest(name, names2) {
  let best = null;
  let bestDistance = 3;
  for (const candidate of names2) {
    if (Math.abs(candidate.length - name.length) >= bestDistance) {
      continue;
    }
    const distance = editDistance2(name.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}
var quoted = (names2) => names2.map((name) => `"${name}"`).join(", ");
var oneOf = (names2) => names2.length > 1 ? `${quoted(names2.slice(0, -1))} or "${names2[names2.length - 1]}"` : quoted(names2);
var shown = (item) => !item.internal;
var names = (list) => Array.isArray(list) ? list.map((item) => typeof item === "string" ? item : item?.name).filter(Boolean) : null;
function spellings(tag) {
  return new Map(Object.entries(tag.attributes).map(([name, definition]) => [name, { name, definition }]));
}
function suggestAttribute(name, tag) {
  const current = Object.entries(tag.attributes).filter(([, definition]) => shown(definition));
  const mistaken = current.find(([, definition]) => definition.mistakes?.includes(name));
  return mistaken ? mistaken[0] : closest(name, current.map(([attribute]) => attribute));
}
function validateDashboard(html, { setup, dictionary, tables, dateColumns, capabilities, frozenOnly = false, figures = false, manifest: given = MANIFEST, bundle = null, scripted = false } = {}) {
  let manifest = bundle === null || bundle === void 0 ? given : bundleManifest(bundle, given);
  if (setup !== void 0 && setup !== null && !SETUPS.includes(setup)) {
    throw new Error(`Unknown setup "${setup}": ${oneOf(SETUPS)}`);
  }
  const engine = capabilities === void 0 || capabilities === null ? null : checkCapabilities(capabilities);
  if (engine) {
    dictionary ?? (dictionary = capabilitiesDictionary(engine));
    tables ?? (tables = engine.tables ?? null);
  }
  const comparisonNames = engine?.comparisons ? engine.comparisons.map((comparison) => comparison.name) : null;
  const paramNames = engine?.params ? Object.keys(engine.params) : null;
  const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  if (dictionary !== void 0 && dictionary !== null) {
    const lists = ["measures", "dimensions", "attributes"].filter((key) => dictionary[key] !== void 0 && dictionary[key] !== null);
    if (!isObject(dictionary) || !lists.length || !lists.every((key) => Array.isArray(dictionary[key]))) {
      throw new TypeError("dictionary is { measures, dimensions, attributes }, each a list of names");
    }
    const { synonyms: synonyms2 } = dictionary;
    if (synonyms2 !== void 0 && synonyms2 !== null && !(isObject(synonyms2) && Object.values(synonyms2).every((name) => typeof name === "string"))) {
      throw new TypeError("dictionary is { measures, dimensions, attributes }, each a list of names, and synonyms: { word: name }");
    }
  }
  if (tables !== void 0 && tables !== null && !(isObject(tables) && Object.values(tables).every(Array.isArray))) {
    throw new TypeError("tables is { table: [columns] }: an object with the list of columns of each table");
  }
  if (dateColumns !== void 0 && dateColumns !== null && !(isObject(dateColumns) && Object.values(dateColumns).every((column) => typeof column === "string"))) {
    throw new TypeError("dateColumns is { table: column }: an object with the date column of each table");
  }
  const text = String(html ?? "");
  const sandbox = setup === "sandbox";
  const errors = [];
  const warnings = [];
  const viewsTaken = Boolean(engine?.views);
  const views = viewsTaken ? extractViews(text).views : [];
  const viewNames = new Set(views.map((view) => view.name));
  const written = /* @__PURE__ */ new Map();
  const staticProblems = [];
  if (/<static-data[\s/>]/i.test(text)) {
    const tree = parseTree(text);
    const filled = Boolean(readScript(tree));
    for (const node of Array.from(elements4(tree)).filter(({ tag }) => tag === STATIC_TAG2)) {
      const name = (node.attrs.name || "").trim();
      const refuse = (message) => staticProblems.push({ offset: node.offset, message });
      if (!name) {
        continue;
      }
      if (!STATIC_NAME.test(name) || isStateResult(name)) {
        refuse(`<static-data name="${name.slice(0, 60)}">: a name is letters without accents, digits and _, starting with a letter: name="gaps".`);
      }
      if (written.has(name)) {
        refuse(`<static-data name="${name}">: two have this name. Give each its own.`);
        continue;
      }
      const content = node.children.map((child) => child.text ?? "").join("");
      written.set(name, null);
      try {
        written.set(name, readRows(name, content));
        if (!content.trim() && !filled) {
          refuse(`<static-data name="${name}"> has no rows: write them in it, [{"country": "France", "gap": 1200}].`);
        }
      } catch (exception) {
        refuse(`${exception.message}.`);
      }
    }
  }
  const lineStarts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    lineStarts.push(index + 1);
  }
  const lineOf = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
  const report = (list, code, offset, tag, attribute, message) => {
    list.push({ code, line: lineOf(offset), ...tag ? { tag } : {}, ...attribute ? { attribute } : {}, message });
  };
  const error = (...args) => report(errors, ...args);
  const warning = (...args) => report(warnings, ...args);
  const checkRules = (tagName, attribute, rules, at) => {
    for (const rule of rules) {
      if (!RULE_LEVELS.includes(rule.level)) {
        const suggestion = closest(rule.level, RULE_LEVELS);
        error("invalid-value", at, tagName, attribute, `"${rule.word}" in ${attribute}: "${rule.level}" is not a level. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}A rule is good, bad or warn, an operator and a number: bad<0.1.`);
      } else if (!Number.isFinite(rule.value)) {
        error("invalid-value", at, tagName, attribute, `"${rule.word}" in ${attribute}: a rule compares with a number, written as the value is (0.1 for 10 %): bad<0.1.`);
      }
    }
  };
  const checkFormats = (tagName, attribute, definition, value, at) => {
    const numbers = definition.values || [];
    const draws = definition.draws || [];
    const cells = draws.filter((word) => !["line", "right", "sparkline"].includes(word));
    const example = cells.length ? "revenue:eur:bar" : draws.length ? "revenue:eur, margin_rate:pct:line" : "revenue:eur";
    const words = `The formats are: ${numbers.join(", ")}, a currency (usd, gbp, currency:USD)${draws.length ? `, and to draw: ${draws.join(", ")}` : ""}.`;
    const badCurrency = (format) => {
      const problem = currencyProblem(format);
      if (problem) {
        error("invalid-value", at, tagName, attribute, `"${format}" in ${attribute}: ${problem}.`);
      }
      return Boolean(problem);
    };
    for (const part of value.split(",")) {
      if (!part.trim()) {
        continue;
      }
      const { shared, entries: [entry] } = parseFormat(part);
      if (shared !== null) {
        if (!badCurrency(shared) && !isNumberFormat(shared, numbers)) {
          const suggestion = closest(shared, numbers);
          error("invalid-value", at, tagName, attribute, `"${shared}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}`);
        }
        continue;
      }
      if (!entry) {
        error("invalid-value", at, tagName, attribute, `"${part.trim()}" in ${attribute} is not column:format. Write for instance ${attribute}="${example}".`);
        continue;
      }
      if (/[()]|::/.test(entry.column)) {
        error("invalid-value", at, tagName, attribute, `"${entry.column}" in ${attribute}: name the measure with as, then use the name: measure="sum(revenue) as revenue" ${attribute}="revenue:eur".`);
      }
      const refused = entry.draw.filter((word) => !draws.includes(word));
      if (refused.length) {
        error("invalid-value", at, tagName, attribute, `"${refused[0]}" in ${attribute}: <${tagName}> does not draw it. ${words}`);
      }
      if (!cells.length && (entry.rules.length || entry.width)) {
        error("invalid-value", at, tagName, attribute, `"${entry.rules[0]?.word || entry.width}" in ${attribute}: rules and widths are for tables and key figures, not <${tagName}>.`);
      }
      checkRules(tagName, attribute, entry.rules, at);
      if (entry.format !== null && /^\d+(\.\d+)?[a-z]+$/i.test(entry.format) && cells.length) {
        error("invalid-value", at, tagName, attribute, `"${entry.format}" in ${attribute}: a width is a number with ${WIDTH_UNITS.join(", ")}: ${entry.column}:14em.`);
      } else if (entry.format !== null && badCurrency(entry.format)) {
      } else if (entry.format !== null && !isNumberFormat(entry.format, numbers)) {
        const twice = [...draws, "line", "right", "bar", "heatmap", "delta", "sparkline"].includes(entry.format.toLowerCase());
        const suggestion = twice ? null : closest(entry.format, [...numbers, ...draws]);
        error("invalid-value", at, tagName, attribute, twice ? `"${entry.column}" has "${entry.format}" twice in ${attribute}: write each word once.` : `"${entry.format}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}`);
      } else if (entry.draw.filter((word) => cells.includes(word)).length > 1) {
        error("invalid-value", at, tagName, attribute, `"${entry.column}" has two cell formats in ${attribute}: one per column, among ${cells.join(", ")}.`);
      }
    }
  };
  const libraryTags = [...Object.keys(manifest.tags), ...manifest.bundle?.absent || []];
  const definedTags = { ...manifest.tags };
  const inline = [];
  for (const { text: json, offset } of definitionBlocks(text)) {
    const { tag, definition, problems } = readBlock(json, { attributes: SHARED_ATTRIBUTES, tags: libraryTags });
    for (const problem of problems) {
      error("invalid-definition", offset, tag, null, problem);
    }
    if (!definition) {
      continue;
    }
    if (Object.hasOwn(definedTags, tag)) {
      error("invalid-definition", offset, tag, null, `BIComponents.define refuses <${tag}>: it is defined twice in the page.`);
      continue;
    }
    const { kind, summary, example, requires, attributes } = definition.manifest;
    definedTags[tag] = { kind, summary, example, requires: requires || [], attributes, inline: true };
    inline.push(definition);
  }
  const inlineChecks = Object.fromEntries(inline.map((definition) => [definition.tag, definition.query.check]));
  for (const offset of oldDefinitions(text)) {
    error("invalid-definition", offset, null, null, OLD_DEFINITION);
  }
  manifest = { ...manifest, tags: definedTags };
  const tagNames = Object.keys(manifest.tags);
  const currentTags = tagNames.filter((name) => shown(manifest.tags[name]));
  const rawText = tagNames.filter((name) => manifest.tags[name].content === "sql");
  const dictionaryNames = {
    measures: names(dictionary?.measures),
    dimensions: names(dictionary?.dimensions),
    attributes: names(dictionary?.attributes)
  };
  const synonyms = dictionary?.synonyms || {};
  const open = /* @__PURE__ */ Object.create(null);
  const sources = /* @__PURE__ */ Object.create(null);
  const dated = [];
  let periodFilter = false;
  const pageFilters = [];
  let frozenData = 0;
  let components = 0;
  let outputTags = 0;
  let unknownTags = 0;
  for (const element of scanHtml(text, { rawText, count: [ROW] })) {
    const { name, offset } = element;
    if (element.type === "open") {
      for (const word of oldClasses(element.attributes)) {
        const at = element.attributes.find((attribute) => attribute.name === "class").offset;
        error("renamed", at, name, "class", `class="${word}" was replaced in 1.12.0 by a tag: write <${OLD_CLASSES[word]}>...</${OLD_CLASSES[word]}> instead of <${name} class="${word}">...</${name}>.`);
      }
      if (!name.includes("-") && !Object.hasOwn(RESOURCES, name)) {
        continue;
      }
    }
    if (Object.hasOwn(RESOURCES, name)) {
      const address = element.attributes?.find((attribute) => attribute.name === RESOURCES[name])?.value?.trim();
      if (element.type === "open" && isPageTag(name, element.attributes)) {
        continue;
      }
      if (sandbox && address && !LOCAL_ADDRESS.test(address)) {
        warning("external-resource", offset, name, RESOURCES[name], `<${name} ${RESOURCES[name]}="${address}">: a sandboxed frame cannot load an address, unless the Host allows this one. Put the code or the styles in the page itself.`);
      }
      continue;
    }
    const tag = Object.hasOwn(manifest.tags, name) ? manifest.tags[name] : void 0;
    if (element.type === "close") {
      const opened = open[name]?.pop();
      if (name === ROW && opened !== void 0 && element.children < 2) {
        warning("row-children", opened, name, null, `<${ROW}> holds ${element.children ? "one element" : "nothing"}: it puts two elements or more side by side. Put in it the elements to show next to each other, or remove it.`);
      }
      continue;
    }
    if (element.selfClosed) {
      error("self-closed-tag", offset, name, null, `<${name} ... /> does not close the tag in HTML: what follows ends up inside it and disappears. Write <${name} ...></${name}>.`);
    } else {
      (open[name] || (open[name] = [])).push(offset);
    }
    if (!tag && oldTag(name)) {
      error("renamed", offset, name, null, oldTag(name));
      unknownTags += 1;
      continue;
    }
    if (!tag && manifest.bundle?.absent.includes(name)) {
      error("not-in-bundle", offset, name, null, `<${name}> is not available in this bundle: write one of its components (${currentTags.filter((current) => DATA_KINDS2.includes(manifest.tags[current].kind)).map((current) => `<${current}>`).join(", ")}), or build the bundle again with import 'bi-components/tags/${name}'.`);
      unknownTags += 1;
      continue;
    }
    if (!tag) {
      const suggestion = closest(name, currentTags);
      warning("unknown-tag", offset, name, null, `<${name}> is not a component: it is left as your own custom element. ${suggestion ? `If you meant a component: <${suggestion}>.` : `The components are: ${currentTags.map((current) => `<${current}>`).join(", ")}.`}`);
      unknownTags += 1;
      continue;
    }
    components += 1;
    outputTags += tag.kind === "output" ? 1 : 0;
    periodFilter || (periodFilter = name === "period-filter");
    if (sandbox && tag.kind === "source" && !(viewsTaken && tag.sandbox === "engine")) {
      const unless = tag.sandbox === "engine" ? ", unless the engine takes views (views in its capabilities)" : "";
      error("not-allowed-in-sandbox", offset, name, null, `<${name}> does not work in a sandboxed dashboard: the frame has no network, its data comes from the Host${unless}. Remove it.`);
    }
    if (sandbox && tag.sandbox === "ignored") {
      warning("ignored-in-sandbox", offset, name, null, `<${name}> has no effect in a sandboxed dashboard: the app keeps the selection in the address (readUrlState and writeUrlState). Remove it.`);
    }
    const known = spellings(tag);
    const attrs = /* @__PURE__ */ Object.create(null);
    const present = /* @__PURE__ */ new Set();
    const offsets = /* @__PURE__ */ Object.create(null);
    const writtenFor = /* @__PURE__ */ Object.create(null);
    for (const attribute of element.attributes) {
      if (attribute.name in attrs) {
        continue;
      }
      attrs[attribute.name] = attribute.value ?? "";
      offsets[attribute.name] = attribute.offset;
      if (known.has(attribute.name)) {
        present.add(known.get(attribute.name).name);
      }
    }
    for (const [attribute, value] of Object.entries(attrs)) {
      const reference = viewReference(value);
      if (reference && reference.fallback !== null) {
        attrs[attribute] = reference.fallback;
      } else if (reference) {
        delete attrs[attribute];
      }
    }
    const hasTable = Boolean(tag.attributes.table && (attrs.table || "").trim());
    const onRows = hasTable && written.has(attrs.table.trim());
    if (DATA_KINDS2.includes(tag.kind)) {
      if (hasTable && isStateResult(attrs.table)) {
        frozenData += 1;
      } else if (frozenOnly) {
        error("not-frozen", offset, name, null, NOT_FROZEN(name));
      }
    }
    if (PAGE_FILTERS.includes(name)) {
      pageFilters.push({ name, offset });
    }
    const oneMeasure = tag.attributes.measure?.type === "measure";
    const several = `<${name}> shows one measure. Write one <${name}> per measure${manifest.tags["data-table"] && name !== "data-table" ? ', or a <data-table measure="..."> for several' : ""}.`;
    for (const [attribute, value] of Object.entries(attrs)) {
      const at = offsets[attribute];
      if (ALWAYS_ACCEPTED.test(attribute)) {
        checkParam(name, attribute, at);
        continue;
      }
      if (!known.has(attribute)) {
        const removed = removedAttribute(name, attribute, tag);
        if (removed) {
          (removed.level === "warning" ? warning : error)(removed.level === "warning" ? "ignored-attribute" : "renamed", at, name, attribute, `"${attribute}" was removed from <${name}> in 1.8.0: ${removed.instead}.`);
          if (STANDS_FOR[attribute]) {
            present.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        if (oldAttribute(attribute)) {
          error("renamed", at, name, attribute, oldAttribute(attribute));
          if (STANDS_FOR[attribute]) {
            present.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        const suggestion = suggestAttribute(attribute, tag);
        if (suggestion) {
          (writtenFor[suggestion] || (writtenFor[suggestion] = [])).push(attribute);
          warning("unknown-attribute", at, name, attribute, `<${name}> has no "${attribute}" attribute: it is ignored. Did you mean "${suggestion}"?`);
        }
        continue;
      }
      const { name: current, definition } = known.get(attribute);
      if (sandbox && current === "where") {
        error("not-allowed-in-sandbox", at, name, attribute, `"where" is refused in a sandboxed dashboard: it is free SQL. Use a <value-filter>, or put the condition in the measure: sum(case when ... then revenue end).`);
      }
      if (sandbox && current === "date-column" && value.trim() && !/^\w{1,100}$/.test(value.trim())) {
        error("not-allowed-in-sandbox", at, name, attribute, `date-column="${value.trim()}" is refused in a sandboxed dashboard: write the name of a column (letters, digits and _), not an expression.`);
      }
      const type = (attrs.type || "select").trim();
      if (definition.types && !definition.types.includes(type)) {
        warning("ignored-attribute", at, name, attribute, `"${attribute}" does nothing with type="${type}" on <${name}>: remove it.`);
      }
      if (definition.only === "table" && !hasTable) {
        error("wrong-mode", at, name, attribute, `"${attribute}" only works with table="...", where measure and by are SQL expressions. Remove it, or add table.`);
      } else if (definition.only === "semantic" && hasTable) {
        error("wrong-mode", at, name, attribute, `"${attribute}" only works without table, with the measures the server knows. Remove it, or remove table.`);
      }
      const trimmed = value.trim();
      const wrong = definition.type === "enum" && trimmed && (definition.list ? splitList(trimmed) : [trimmed]).find((word) => !definition.values.includes(word));
      if (wrong && Object.hasOwn(REMOVED_VALUES, current) && Object.hasOwn(REMOVED_VALUES[current], wrong)) {
        error("renamed", at, name, attribute, `${attribute}="${wrong}" was removed in 1.8.0: write ${REMOVED_VALUES[current][wrong]}.`);
      } else if (wrong && definition.open && COMPARISON_NAME.test(wrong)) {
        if (!comparisonNames && !Object.hasOwn(COMPARISON_METHODS, wrong)) {
          warning("invalid-value", at, name, attribute, `${attribute}="${wrong}" is not ${definition.values.join(", ")} nor a comparison the components know (${Object.keys(COMPARISON_METHODS).join(", ")}): it works only if the engine declares it. Give the capabilities of the engine to check it.`);
        }
      } else if (wrong && current === "variation") {
        error("invalid-value", at, name, attribute, variationError(wrong));
      } else if (wrong) {
        const suggestion = closest(wrong, definition.values);
        error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a value of "${attribute}" on <${name}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}The values are: ${definition.values.join(", ")}.`);
      } else if (definition.type === "integer" && !/^\d+$/.test(trimmed)) {
        error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a whole number. Write for instance ${attribute}="10".`);
      } else if (definition.type === "json") {
        try {
          JSON.parse(value);
        } catch (exception) {
          error("invalid-value", at, name, attribute, `The value of "${attribute}" is not JSON (${exception.message}). Write for instance ${attribute}='{"key": "value"}'.`);
        }
      } else if (definition.type === "formats") {
        checkFormats(name, attribute, definition, value, at);
      } else if (definition.type === "format") {
        const { format: own, rules } = figureFormat(value, attrs.measure);
        const problem = currencyProblem(own);
        if (problem) {
          error("invalid-value", at, name, attribute, `"${own}" in ${attribute}: ${problem}.`);
        } else if (own && !isNumberFormat(own) && !isPattern(own)) {
          const figure = splitList(attrs.measure).map((one) => splitAlias(one).alias || one)[0] || "revenue";
          const last = own.slice(own.lastIndexOf(":") + 1).trim();
          const other = own.includes(":") && (isNumberFormat(last) || isPattern(last));
          const suggestion = other ? last : closest(last, NAMED_FORMATS);
          error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a format of <${name}>${other ? `, which has one measure, ${figure}` : ""}. Write ${attribute}="${suggestion || "eur"}" (or "${figure}:${suggestion || "eur"}"): ${NAMED_FORMATS.join(", ")}, a currency (usd, gbp, currency:USD) or a spreadsheet pattern (#,##0.0).`);
        }
        checkRules(name, attribute, rules, at);
      } else if (tag.kind === "chart" && Object.hasOwn(CHART_SETTINGS, current)) {
        try {
          CHART_SETTINGS[current](value);
        } catch (exception) {
          error("invalid-value", at, name, attribute, exception.message);
        }
      }
      if (name === "period-filter") {
        checkPeriod(name, attribute, current, value, at);
      }
      if (current === "link" && tag.kind !== "output") {
        checkLink(name, attribute, value, attrs, at);
      }
      if (definition.type === "measure" && oneMeasure && splitList(value).length > 1) {
        error("several-measures", at, name, attribute, `${attribute}="${value}" has ${splitList(value).length} measures. ${several}`);
      }
      if (!hasTable) {
        checkNames(name, attribute, current, definition, value, at, Boolean("time" in attrs));
      }
    }
    if (present.has("repeat-by") && tag.attributes["repeat-by"]) {
      const measures = splitList(attrs.measure ?? attrs.value);
      if (present.has("breakdown-by")) {
        error("conflicting-attributes", offsets["repeat-by"], name, "repeat-by", `breakdown-by and repeat-by cannot be used together on <${name}>: a chart takes one second dimension. Keep one of the two.`);
      } else if (measures.length > 1) {
        error("conflicting-attributes", offsets["repeat-by"], name, "repeat-by", `repeat-by takes one measure: write one <${name}> per measure, or measure="${measures[0]}".`);
      }
    }
    if ((attrs.type || "").trim() === "range" && tag.attributes.min && !hasTable && !(present.has("min") && present.has("max"))) {
      error("missing-attribute", offset, name, "min", `<${name} type="range"> needs min and max, or table to read them from the data: min="0" max="1000".`);
    }
    for (const group of tag.requires || []) {
      const members = group;
      if (!members.some((member) => present.has(member))) {
        const example = tag.example ? ` As in ${tag.example}` : "";
        const written2 = members.flatMap((member) => (writtenFor[member] || []).map((attribute) => `"${attribute}" is not "${member}"`));
        const hint = written2.length ? ` ${written2.join(", ")}.` : "";
        error("missing-attribute", offset, name, members[0], `<${name}> needs ${members.length > 1 ? `one of these attributes: ${members.join(", ")}` : `a "${members[0]}" attribute`}.${hint}${example}`);
      }
    }
    if (tag.attributes.subtotals && "subtotals" in attrs && attrs.subtotals !== "false" && splitList(attrs.by).length < 2) {
      warning("subtotals-one-dimension", offsets.subtotals, name, "subtotals", `<${name} subtotals> needs two dimensions or more in by: by="country, category". With one, it shows no subtotal.`);
    }
    const broken = brokenRule(definitionOf2(name)?.query?.check ?? inlineChecks[name] ?? manifest.bundle?.components?.[name]?.check, attrs);
    if (broken) {
      error(broken.code, offset, name, null, broken.message);
    }
    if (engine) {
      checkModes(name, tag, attrs, present, hasTable, offset, offsets);
    }
    if (onRows) {
      checkRows(name, tag, attrs, offset, offsets);
    } else if (hasTable && (tables || setup !== "page")) {
      checkTableQuery(name, tag, attrs, offset);
    }
    const sourceName = (attrs.name || "").trim();
    if (tag.kind === "source" && tag.attributes["date-column"] && sourceName && (!sandbox || viewsTaken && tag.sandbox === "engine") && !Object.hasOwn(sources, sourceName)) {
      sources[sourceName] = { tag: name, dateColumn: (attrs["date-column"] || "").trim() || null };
    }
    if (hasTable && tag.attributes["date-column"] && !isStateResult(attrs.table) && !onRows) {
      dated.push({ name, offset, attrs, offsets, needs: dateNeeds(tag, attrs) });
    }
  }
  function dateNeeds(tag, attrs) {
    const needs = [];
    const written2 = (attribute) => attrs[attribute] ? `${attribute}="${attrs[attribute]}"` : attribute;
    const time = tag.attributes.time;
    if (time && "time" in attrs && (!time.list || splitList(attrs.time).length)) {
      needs.push({ attribute: "time", written: written2("time") });
    }
    if (tag.attributes.format?.draws?.includes("sparkline")) {
      const sparklines = parseFormat(attrs.format).entries.filter((entry) => entry.sparkline);
      if (sparklines.length) {
        needs.push({ attribute: "format", written: `${sparklines[0].column}:sparkline in format` });
      }
    } else if (tag.attributes.sparkline && "sparkline" in attrs) {
      needs.push({ attribute: "sparkline", written: written2("sparkline") });
    }
    if (tag.attributes.compare && tag.attributes.compare.only !== "semantic" && "compare" in attrs) {
      needs.push({ attribute: "compare", written: written2("compare") });
    }
    return needs;
  }
  const checkedDateColumns = /* @__PURE__ */ new Set();
  for (const { name, offset, attrs, offsets, needs } of dated) {
    const table = attrs.table.trim();
    if ((attrs["date-column"] || "").trim()) {
      continue;
    }
    const source = Object.hasOwn(sources, table) ? sources[table] : null;
    const fromOption = dateColumns && Object.hasOwn(dateColumns, table) ? dateColumns[table].trim() || null : null;
    const column = source?.dateColumn || fromOption;
    const where = source ? `<${source.tag} name="${table}">` : "dateColumns";
    if (column) {
      if (tables && Object.hasOwn(tables, table) && !checkedDateColumns.has(table)) {
        checkedDateColumns.add(table);
        try {
          validateExpression(column, tables[table]);
        } catch (exception) {
          error("invalid-table-query", offset, name, null, `The date column of ${table} (${source?.dateColumn ? `date-column="${column}" on ${where}` : `dateColumns: "${column}"`}): ${exception.message}. The columns of ${table} are: ${tables[table].join(", ")}.`);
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
      error("missing-date-column", offsets[needs[0].attribute], name, needs[0].attribute, `${what.join(" and ")} on <${name} table="${table}"> ${what.length > 1 ? "need" : "needs"} the date column of ${table}, and none is known: ${fix}.${source?.tag === "source-table" ? ` As in <source-table name="${table}" url="..." date-column="date">.` : ""}`);
    } else if (periodFilter) {
      warning("period-ignored", offset, name, null, `The period of the <period-filter> does not apply to <${name} table="${table}">: ${table} has no date column, so it shows every date. To filter it, ${fix}.`);
    }
  }
  function checkPeriod(tagName, attribute, current, value, at) {
    const words = `The presets are ${PRESETS.slice(0, 3).join(", ")}, <N>d, <N>m (the last N days or months), ${PRESETS.slice(3).join(", ")}`;
    if (current === "default" && value.trim() && !isPeriodDefault(value)) {
      const suggestion = closest(value.trim(), PRESETS);
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}" is neither a preset nor two dates: the period would be left open. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}; or two dates: ${attribute}="2026-06-01, 2026-11-30".`);
    }
    if (current === "presets") {
      const wrong = splitList(value).map((item) => item.split(":")[0].trim()).find((word) => !isPreset(word));
      if (wrong !== void 0) {
        const suggestion = closest(wrong, PRESETS);
        error("invalid-value", at, tagName, attribute, `"${wrong}" in ${attribute} is not a preset: it is left out. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}.`);
      }
    }
  }
  function checkLink(tagName, attribute, value, attrs, at) {
    if (!isSafeLink(value.replace(/\{[^{}]*\}/g, "x"))) {
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}": a link is an http or https address, or one relative to the page. Write for instance ${attribute}="https://shop.example.com/stores/{store}".`);
      return;
    }
    const columns = [...splitList(attrs.by), ...splitList(attrs.attributes), ...splitList(attrs.measure ?? attrs.value)];
    const names2 = linkNames(value);
    if (!names2.length) {
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}" names no column: write the column whose value goes in the address between braces, ${attribute}="https://shop.example.com/stores/{store}".`);
    }
    for (const written2 of names2) {
      if (!pickColumns([written2], columns).length) {
        error("invalid-value", at, tagName, attribute, `{${written2}} in ${attribute} is not a column of the table. The columns are: ${columns.map((column) => splitAlias(column).alias || column).join(", ")}.`);
      }
    }
  }
  function checkModes(tagName, tag, attrs, present, hasTable, offset, offsets) {
    const modes = engine.modes;
    const type = (attrs.type || "select").trim();
    const asksMeasures = Object.entries(tag.attributes).some(([attribute, definition]) => (definition.type === "measure" || definition.type === "measures") && !definition.internal && present.has(attribute));
    const asksValues = tag.kind === "filter" && present.has("dimension") && !present.has("choices") && Boolean(tag.attributes.choices?.types?.includes(type));
    if (hasTable && !modes.includes("table") && !isStateResult(attrs.table) && !written.has(attrs.table.trim())) {
      const instead = modes.includes("semantic") ? " Remove table, and use the measures and dimensions the engine knows." : "";
      error("mode-not-accepted", offsets.table ?? offset, tagName, "table", `The engine does not accept SQL expressions (table="..."): it accepts ${listModes(modes)}.${instead}`);
    } else if (!hasTable && (asksMeasures || asksValues) && !modes.includes("semantic")) {
      const instead = modes.includes("table") ? ' Add table="..." and write SQL expressions.' : "";
      error("mode-not-accepted", offset, tagName, null, `The engine does not accept named measures and dimensions: it accepts ${listModes(modes)}.${instead}`);
    }
    if (!comparisonNames) {
      return;
    }
    const known = comparisonNames.length ? `The engine knows: ${comparisonNames.join(", ")}.` : "The engine compares no period.";
    const compare = (attrs.compare ?? "").trim();
    const method = Object.hasOwn(COMPARISONS, compare) ? COMPARISONS[compare] : compare;
    if (!hasTable && tag.attributes.compare && "compare" in attrs && method && COMPARISON_NAME.test(method) && compare !== "auto" && !comparisonNames.includes(method)) {
      const asks = method === compare ? "" : ` asks the engine for "${method}", which it`;
      error("comparison-not-accepted", offsets.compare, tagName, "compare", `compare="${compare}"${asks || " is a comparison the engine"} does not know. ${known}`);
    }
    if (tagName === "option-filter" && (attrs.option || "").trim() === "period_comparison_method") {
      for (const choice of splitList(attrs.choices)) {
        const word = choice.split(":")[0].trim();
        const method2 = Object.hasOwn(COMPARISONS, word) ? COMPARISONS[word] : word;
        if (method2 && !comparisonNames.includes(method2)) {
          error("comparison-not-accepted", offsets.choices, tagName, "choices", `"${word}" in choices is a comparison the engine does not know. ${known}`);
        }
      }
    }
  }
  function checkParam(tagName, attribute, at) {
    if (!paramNames || !attribute.startsWith("param-") || attribute.length <= 6) {
      return;
    }
    const param = attribute.slice(6).replace(/-/g, "_");
    if (!paramNames.includes(param)) {
      const suggestion = closest(param, paramNames);
      const list = paramNames.length ? `The params of the engine are: ${paramNames.join(", ")}.` : "The engine reads no param.";
      error("unknown-param", at, tagName, attribute, `The engine does not read the param "${param}".${suggestion ? ` Did you mean "param-${suggestion.replace(/_/g, "-")}"?` : ""} ${list}`);
    }
  }
  function checkNames(tagName, attribute, current, definition, value, at, timeSeries) {
    const check = (written2, allowed, code, what) => {
      if (!allowed || allowed.includes(written2)) {
        return;
      }
      const synonym = Object.hasOwn(synonyms, written2) && allowed.includes(synonyms[written2]) ? synonyms[written2] : null;
      const suggestion = synonym || closest(written2, allowed);
      const list = allowed.length < 30 ? ` The ${what}s are: ${allowed.join(", ")}.` : "";
      error(code, at, tagName, attribute, `"${written2}" is not a ${what} the server knows.${suggestion ? ` Did you mean "${suggestion}"?` : ""}${list}`);
    };
    if (current === "sort-by") {
      const { sort_by: sortBy } = parseSort(value);
      const { measures, dimensions, attributes } = dictionaryNames;
      if (sortBy && measures && dimensions && !timeSeries) {
        check(sortBy, [...measures, ...dimensions, ...attributes || []], "unknown-measure", "measure or dimension");
      }
    } else if (definition.type === "measure" || definition.type === "measures") {
      splitList(value).forEach((written2) => check(written2, dictionaryNames.measures, "unknown-measure", "measure"));
    } else if (definition.type === "dimension" || definition.type === "dimensions") {
      const described = current === "attributes" || current === "color";
      splitList(value).forEach((written2) => check(written2, described ? dictionaryNames.attributes : dictionaryNames.dimensions, "unknown-dimension", described ? "attribute" : "dimension"));
    }
  }
  function checkTableQuery(tagName, tag, attrs, offset) {
    const { where: _, ...rest } = attrs;
    const queryAttrs = tag.kind === "filter" ? { table: rest.table, by: rest.dimension } : rest;
    try {
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === "measures" }), queryAttrs);
      const view = (viewNames.has(spec.table) || isStateResult(spec.table)) && !(tables && Object.hasOwn(tables, spec.table));
      if (tables && !view && !Object.hasOwn(tables, spec.table)) {
        throw new Error(`Unknown table: ${spec.table}`);
      }
      if (tables && !view) {
        validateTableSpec(spec, tables);
      } else {
        checkTableSpec(spec);
      }
    } catch (exception) {
      const known = [...Object.keys(tables || {}), ...Array.from(viewNames)];
      const hint = tables && /^Unknown table/.test(exception.message) ? known.length || !viewsTaken ? ` The tables are: ${known.join(", ")}.` : " Write a <source-view> of that name." : tables && Object.hasOwn(tables, queryAttrs.table?.trim()) && /^Unknown column/.test(exception.message) ? ` The columns of ${queryAttrs.table.trim()} are: ${tables[queryAttrs.table.trim()].join(", ")}.` : "";
      error("invalid-table-query", offset, tagName, null, `${exception.message}.${hint}`);
    }
  }
  function checkRows(tagName, tag, attrs, offset, offsets) {
    const name = attrs.table.trim();
    const refused = attributeProblem(tagName, attrs);
    if (refused) {
      error("static-data", offsets[refused.attribute] ?? offset, tagName, refused.attribute, `${refused.message}.`);
      return;
    }
    const queryAttrs = tag.kind === "filter" ? { table: attrs.table, by: attrs.dimension } : attrs;
    try {
      const table = written.get(name);
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === "measures" }), queryAttrs);
      if (table) {
        checkQuery(name, table, spec);
      }
    } catch (exception) {
      error("static-data", offset, tagName, null, `${exception.message}.`);
    }
  }
  for (const { offset, message } of staticProblems) {
    error("static-data", offset, STATIC_TAG2, null, message);
  }
  for (const name of written.keys()) {
    if (Object.hasOwn(sources, name) || tables && Object.hasOwn(tables, name)) {
      warning("static-data", 0, STATIC_TAG2, null, `<static-data name="${name}"> has the name of a table: the components read the rows of the page. Give it another name.`);
    }
  }
  for (const problem of viewProblems(views, { tables: engine?.views?.tables, maxViews: engine?.views?.max_views })) {
    error(problem.code, problem.offset, "source-view", null, problem.message);
  }
  for (const [name, offsets] of Object.entries(open)) {
    for (const offset of offsets) {
      error("unclosed-tag", offset, name, null, `<${name}> is not closed: what follows ends up inside it and disappears. Add </${name}>.`);
    }
  }
  if (frozenData || frozenOnly) {
    for (const { name, offset } of pageFilters) {
      error("frozen-filter", offset, name, null, FROZEN_FILTER);
    }
  }
  if (!components && !unknownTags) {
    warning("no-component", 0, null, null, `The document has no component. A dashboard is HTML with tags such as ${currentTags.slice(0, 3).map((current) => `<${current}>`).join(", ")}.`);
  }
  if (outputTags || /\sfor\s*=/i.test(text)) {
    for (const problem of checkOutputs(withViewDefaults(parseTree(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline) })) {
      if (problem.code === "not-in-bundle") {
        continue;
      }
      const entry = { code: problem.code, line: lineOf(problem.offset), ...problem.tag ? { tag: problem.tag } : {}, ...problem.attribute ? { attribute: problem.attribute } : {}, message: problem.message, ...problem.output ? { output: problem.output } : {} };
      (problem.level === "error" ? errors : warnings).push(entry);
    }
  }
  if (!scripted && /<script/i.test(text)) {
    const root = scopeDocument(withViewDefaults(parseTree(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline) });
    const refused = frozenOnly ? readScript(root)?.node : null;
    if (refused) {
      error("frozen-script", refused.offset, "script", null, FROZEN_SCRIPT);
    }
    for (const problem of refused ? [] : checkDashboardScript(root)) {
      error(problem.code, problem.offset, problem.tag, problem.attribute, problem.message);
    }
    for (const problem of checkOrdinaryScripts(root)) {
      warning(problem.code, problem.offset, problem.tag, null, problem.message);
    }
  }
  if (/<bi-(markdown|value)(?![\w-])/i.test(text)) {
    for (const problem of checkMarkdown(parseTree(text), text, { manifest, figures })) {
      const { level, ...entry } = problem;
      (level === "error" ? errors : warnings).push(entry);
    }
  }
  const byLine = (a, b) => a.line - b.line;
  errors.sort(byLine);
  warnings.sort(byLine);
  return { ok: errors.length === 0, errors, warnings };
}

export {
  decodeEntities,
  SETUPS,
  scanHtml,
  validateDashboard
};
