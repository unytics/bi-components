import {
  dictionaryText
} from "./host-HCQLGA4G.js";
import {
  dashboardFromHtml,
  validateDashboardJson
} from "./host-ZFPK7RSZ.js";
import {
  MANIFEST
} from "./host-E5UH7JOA.js";

// packages/catalog_core.js
import { measuresDictionary } from "../../src/measures.js";
import { checkCapabilities, capabilitiesDictionary } from "../../src/capabilities.js";
import { componentName } from "../../packages/core.js";
var KINDS = ["value", "chart", "table", "filter"];
var PAGE_TAGS = /* @__PURE__ */ new Set(["url-state", "bi-value"]);
var SQL_TYPES = /* @__PURE__ */ new Set(["table", "sql"]);
var LIST_TYPES = /* @__PURE__ */ new Set(["measures", "dimensions", "formats"]);
var TEXT_OR_NUMBER = /* @__PURE__ */ new Set(["text", "css-length"]);
var PARAMS_PROP = "params";
var SPAN_PROP = "span";
var DASHBOARD = "Dashboard";
var propName = (attribute) => attribute.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
var isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var DESCRIPTIONS = {
  measure: 'What to compute: the name of a measure. Bar, line, area, scatter, funnel and waterfall charts and tables take several, as a list: ["revenue", "margin_rate"].'
};
function propDescription(attribute, definition) {
  if (DESCRIPTIONS[attribute] && ["measure", "measures"].includes(definition.type)) {
    return DESCRIPTIONS[attribute];
  }
  return definition.description.replace(/\b([a-z][a-z0-9]*(?:-[a-z0-9]+)*)="([^"]*)"/g, (_, name, value) => `${propName(name)}: "${value}"`);
}
function offered(definition) {
  return !definition.internal && definition.only !== "table" && !SQL_TYPES.has(definition.type);
}
function catalogComponents(manifest = MANIFEST) {
  const components = [];
  for (const [tag, definition] of Object.entries(manifest.tags)) {
    if (definition.internal || !KINDS.includes(definition.kind) || PAGE_TAGS.has(tag)) {
      continue;
    }
    const props = Object.entries(definition.attributes).filter(([, attribute]) => offered(attribute)).map(([attribute, attributeDefinition]) => ({
      name: propName(attribute),
      attribute,
      definition: attributeDefinition,
      description: propDescription(attribute, attributeDefinition)
    }));
    const names = new Set(props.map((prop) => prop.attribute));
    const requires = (definition.requires || []).map((group) => group.filter((attribute) => names.has(attribute)).map(propName)).filter((group) => group.length);
    const [node] = dashboardFromHtml(definition.example);
    const example = {};
    for (const [attribute, value] of Object.entries(node || {})) {
      if (attribute !== "tag" && attribute !== "children" && names.has(attribute)) {
        example[propName(attribute)] = value;
      }
    }
    components.push({
      name: componentName(tag),
      tag,
      kind: definition.kind,
      summary: definition.summary,
      example,
      requires,
      props,
      params: definition.kind !== "filter"
    });
  }
  return components;
}
function dataOf({ measures, capabilities, dictionary } = {}) {
  if (measures) {
    return { names: measuresDictionary(measures), text: dictionaryText({ measures }), capabilities: null };
  }
  if (capabilities) {
    const checked = checkCapabilities(capabilities);
    return { names: capabilitiesDictionary(checked), text: dictionaryText({ capabilities: checked }), capabilities: checked };
  }
  if (dictionary) {
    return { names: dictionary, text: dictionaryText({ dictionary }), capabilities: null };
  }
  return { names: null, text: "", capabilities: null };
}
var byName = /* @__PURE__ */ new Map();
function componentsByName(manifest) {
  if (!byName.has(manifest)) {
    byName.set(manifest, new Map(catalogComponents(manifest).map((component) => [component.name, component])));
  }
  return byName.get(manifest);
}
function propsToNode(component, props) {
  const node = { tag: component.tag };
  const attributes = new Map(component.props.map((prop) => [prop.name, prop.attribute]));
  const problems = [];
  for (const [name, value] of Object.entries(props || {})) {
    if (value === void 0 || value === null || value === false) {
      continue;
    }
    if (name === PARAMS_PROP && component.params) {
      if (!isObject(value)) {
        problems.push({ prop: name, message: `${PARAMS_PROP} is an object: { "scope": "like_for_like" }` });
        continue;
      }
      for (const [param, paramValue] of Object.entries(value)) {
        node[`param-${param}`] = paramValue;
      }
      continue;
    }
    if (name === SPAN_PROP) {
      if (Number.isInteger(value) && value > 1) {
        node.class = `col-span-${Math.min(value, 4)}`;
      }
      continue;
    }
    const attribute = attributes.get(name) ?? name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    node[attribute] = Array.isArray(value) && value.every((item) => typeof item === "string") ? value.join(", ") : value;
  }
  return { node, problems };
}
function treeToDashboardJson(items, root, { manifest = MANIFEST } = {}) {
  const components = componentsByName(manifest);
  const all = new Map(items.map((item) => [item.id, item]));
  const paths = {};
  const problems = [];
  const seen = /* @__PURE__ */ new Set();
  function convert(id, path) {
    const item = all.get(id);
    if (!item) {
      problems.push({ componentId: id, message: `"${id}" is a child that no component has as its id` });
      return null;
    }
    if (seen.has(id)) {
      problems.push({ componentId: id, message: `"${id}" is placed twice: a component has one parent` });
      return null;
    }
    seen.add(id);
    paths[path] = id;
    const component = components.get(item.name);
    if (component) {
      const { node: node2, problems: found } = propsToNode(component, item.props);
      found.forEach((problem) => problems.push({ componentId: id, message: problem.message }));
      if (item.children?.length) {
        problems.push({ componentId: id, message: `${item.name} holds no other component` });
      }
      return node2;
    }
    const children = (item.children || []).map((child, index) => convert(child, `${path}.children[${index}]`)).filter((child) => child !== null);
    if (typeof item.text === "string" && !children.length) {
      return { tag: "p", children: [item.text] };
    }
    if (item.name === DASHBOARD) {
      const columns = Number.isInteger(item.props?.columns) ? Math.min(Math.max(item.props.columns, 1), 4) : 1;
      const title = typeof item.props?.title === "string" && item.props.title ? [{ tag: "h2", children: [item.props.title] }] : [];
      return { tag: "div", class: `grid grid-cols-${columns} gap-4`, children: [...title, ...children] };
    }
    return { tag: "div", children };
  }
  const node = convert(root, "dashboard[0]");
  const unplaced = items.filter((item) => !seen.has(item.id) && components.has(item.name));
  for (const item of unplaced) {
    problems.push({ componentId: item.id, message: `${item.name} "${item.id}" is in no Dashboard: give its id to the children of one` });
  }
  return { json: { dashboard: node ? [node] : [] }, paths, problems };
}
function componentIdOf(paths, path) {
  let current = path || "";
  while (current) {
    if (Object.hasOwn(paths, current)) {
      return paths[current];
    }
    const cut = current.search(/(\.[^.[\]]+|\[\d+\])$/);
    current = cut > 0 ? current.slice(0, cut) : "";
  }
  return null;
}
function inCatalogWords(message, manifest) {
  let text = String(message ?? "");
  for (const component of componentsByName(manifest).values()) {
    text = text.split(`<${component.tag}>`).join(component.name);
  }
  return text.replace(/"([a-z0-9]+(?:-[a-z0-9]+)+)"/g, (match, attribute) => attribute.startsWith("param-") ? match : `"${propName(attribute)}"`);
}
var STRICT_WARNINGS = ["unknown-tag", "unknown-attribute"];
function validateTree(items, root, { measures, capabilities, dictionary, manifest = MANIFEST, setup = "backend" } = {}) {
  const { json, paths, problems } = treeToDashboardJson(items, root, { manifest });
  const errors = problems.map((problem) => ({ code: "shape", ...problem }));
  if (!json.dashboard.length) {
    return { ok: false, errors, warnings: [], json };
  }
  const data = dataOf({ measures, capabilities, dictionary });
  const result = validateDashboardJson(json, { setup, dictionary: data.names ?? void 0, capabilities: data.capabilities ?? void 0, manifest });
  const located = (problem) => ({
    code: problem.code,
    componentId: componentIdOf(paths, problem.path),
    ...problem.attribute ? { prop: problem.attribute.startsWith("param-") ? problem.attribute : propName(problem.attribute) } : {},
    message: inCatalogWords(problem.message, manifest)
  });
  const strict = result.warnings.filter((warning) => STRICT_WARNINGS.includes(warning.code));
  errors.push(...result.errors.map(located), ...strict.map(located));
  const warnings = result.warnings.filter((warning) => !STRICT_WARNINGS.includes(warning.code)).map(located);
  return { ok: !errors.length, errors, warnings, json };
}
function problemsText(errors, { intro = "The components have problems. Fix them and send the components again:" } = {}) {
  const lines = Array.from(new Set(errors.map((error) => `- ${error.componentId ? `${error.componentId}: ` : ""}${error.message}`)));
  return `${intro}
${lines.slice(0, 20).join("\n")}`;
}
function typeText(definition) {
  if (definition.type === "boolean") {
    return "true";
  }
  if (definition.type === "integer") {
    return "a number";
  }
  if (definition.type === "enum") {
    return definition.values.map((value) => `"${value}"`).join(" | ");
  }
  if (LIST_TYPES.has(definition.type)) {
    return "a name or a list";
  }
  return "a text";
}
function catalogReference({ manifest = MANIFEST, write }) {
  const components = catalogComponents(manifest);
  const describe = (prop) => `- ${prop.name} (${typeText(prop.definition)}): ${prop.description}`;
  const uses = /* @__PURE__ */ new Map();
  for (const component of components) {
    for (const prop of component.props) {
      const key = describe(prop);
      uses.set(key, (uses.get(key) || 0) + 1);
    }
  }
  const isShared = (prop) => uses.get(describe(prop)) >= 3;
  const shared = /* @__PURE__ */ new Map();
  for (const component of components) {
    for (const prop of component.props.filter(isShared)) {
      shared.set(describe(prop), prop);
    }
  }
  const lines = [
    "### Shared props",
    "",
    ...Array.from(shared.keys()),
    `- ${PARAMS_PROP} (an object): anything else the engine understands: { "scope": "like_for_like" }. Not on filters.`,
    `- ${SPAN_PROP} (a number): in a Dashboard of several columns, how many this component takes.`
  ];
  const headings = { value: "Key figures", chart: "Charts", table: "Tables", filter: "Filters" };
  for (const kind of KINDS) {
    const group = components.filter((component) => component.kind === kind);
    lines.push("", `### ${headings[kind]}`);
    for (const component of group) {
      const own = component.props.filter((prop) => !isShared(prop));
      const common = component.props.filter(isShared).map((prop) => prop.name);
      lines.push("", `${component.name}: ${component.summary}`, write(component, component.example));
      if (common.length) {
        lines.push(`Shared props: ${common.join(", ")}.`);
      }
      lines.push(...own.map(describe));
    }
  }
  return lines.join("\n");
}
var RULES = [
  "Figures come from the engine of the application: never write a figure, a row or a series yourself. Name a measure and the dimensions to split it by; the component asks the engine and draws what it answers.",
  "Use only the measures and dimensions of the data dictionary below. Any other name is refused.",
  "Put the components of a dashboard in one Dashboard: it connects them to the engine. A filter in a Dashboard filters every component of it; a click on a bar or a row filters the others too.",
  'Keep each chart to one or two measures. Several measures: a list, ["revenue", "orders"].'
];

export {
  TEXT_OR_NUMBER,
  PARAMS_PROP,
  SPAN_PROP,
  DASHBOARD,
  catalogComponents,
  dataOf,
  propsToNode,
  treeToDashboardJson,
  validateTree,
  problemsText,
  catalogReference,
  RULES
};
