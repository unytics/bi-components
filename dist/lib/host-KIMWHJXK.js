import {
  DASHBOARD,
  PARAMS_PROP,
  RULES,
  SPAN_PROP,
  TEXT_OR_NUMBER,
  catalogComponents,
  catalogReference,
  dataOf,
  treeToDashboardJson,
  validateTree
} from "./host-JLRNSXQ2.js";
import {
  MANIFEST
} from "./host-E5UH7JOA.js";

// packages/a2ui/index.js
var PROTOCOL_VERSION = "1.0";
var CATALOG_ID = "https://unytics.io/bi-components/dist/bi-components.catalog.json";
var COMMON = "common_types.json#/$defs";
var DICTIONARY_SLOT = "{{DATA_DICTIONARY}}";
var STATE_PATH = "/dashboard";
var LISTS = /* @__PURE__ */ new Set(["measures", "dimensions", "formats"]);
var NAMES = { measure: "Measure", measures: "Measure", dimension: "Dimension", dimensions: "Dimension" };
function propSchema(definition, names) {
  const described = (schema) => schema;
  if (definition.type === "boolean") {
    return described({ type: "boolean" });
  }
  if (definition.type === "integer") {
    return described({ type: "integer" });
  }
  if (definition.type === "enum" && !definition.list) {
    return described({ enum: [...definition.values, true] });
  }
  if (TEXT_OR_NUMBER.has(definition.type) && !definition.list) {
    return described({ anyOf: [{ type: "string" }, { type: "number" }] });
  }
  const one = names && NAMES[definition.type] ? { $ref: `#/$defs/${NAMES[definition.type]}` } : { type: "string" };
  if (LISTS.has(definition.type) || definition.list) {
    return described({ anyOf: [one, { type: "array", items: one, minItems: 1 }] });
  }
  return described(one);
}
var compact = (value) => JSON.stringify(value);
var exampleLine = (component, props) => compact({ id: component.tag.replace(/-/g, "_"), component: component.name, ...props });
function componentSchema(component, names) {
  const properties = { component: { const: component.name } };
  for (const prop of component.props) {
    properties[prop.name] = propSchema(prop.definition, names);
  }
  if (component.params) {
    properties[PARAMS_PROP] = { type: "object", additionalProperties: { type: ["string", "number", "boolean"] }, description: 'Anything else the engine understands: { "scope": "like_for_like" } travels as params.scope in the query.' };
  }
  properties[SPAN_PROP] = { type: "integer", minimum: 1, maximum: 4, description: "In a Dashboard of several columns: how many this component takes." };
  return {
    type: "object",
    description: `${component.summary} Example: ${exampleLine(component, component.example)}`,
    properties,
    required: ["component"],
    ...component.requires.length ? { allOf: component.requires.map((group) => ({ anyOf: group.map((prop) => ({ required: [prop] })) })) } : {}
  };
}
var DASHBOARD_SCHEMA = {
  type: "object",
  description: "The components of BI Components connected to the engine of the application: put the charts, key figures, tables and filters of a dashboard in its children. Filters in it filter every component in it. The connection is the application's: the agent never gives one.",
  properties: {
    component: { const: DASHBOARD },
    children: { $ref: `${COMMON}/ChildList`, description: "The ids of the components of the dashboard, in order: components of this catalog, or of another (a Text, a Row) placed with @catalogId." },
    title: { type: "string", description: "A title above the dashboard." },
    columns: { type: "integer", minimum: 1, maximum: 4, description: "Lay the children out in a grid of this many columns (1)." },
    onFilterChange: { $ref: `${COMMON}/Action`, description: `Sent when the viewer changes a filter, the period or an option. The state is first written to the data model at ${STATE_PATH} ({ filters, dateRange, options }): refer to it in the context of the event, { "@path": "${STATE_PATH}/filters" }.` }
  },
  required: ["component", "children"]
};
function instructions(components, { text, intro }) {
  const example = [
    { id: "root", component: DASHBOARD, columns: 2, children: ["period", "revenue", "by_country", "trend"] },
    { id: "period", component: "PeriodFilter", presets: "ytd, last_year", span: 2 },
    { id: "revenue", component: "ScoreCard", measure: "revenue", compare: "year" },
    { id: "by_country", component: "BarChart", measure: "revenue", by: "country", horizontal: true },
    { id: "trend", component: "LineChart", measure: ["revenue", "orders"], time: "month", span: 2 }
  ];
  return [
    intro,
    "",
    "## Rules",
    "",
    ...RULES.map((rule, index) => `${index + 1}. ${rule}`),
    `${RULES.length + 1}. Component ids are identifiers: revenue_card, byCountry. The root of a surface of this catalog is a ${DASHBOARD} with the id "root".`,
    "",
    "## Example",
    "",
    "```json",
    `[${compact({ version: PROTOCOL_VERSION, createSurface: { surfaceId: "sales", catalogId: CATALOG_ID, components: example } })}]`,
    "```",
    "",
    "## Components",
    "",
    `${DASHBOARD}: ${DASHBOARD_SCHEMA.description}`,
    `- title, columns (1 to 4), children; onFilterChange: an action sent when the viewer filters (the state is at ${STATE_PATH}).`,
    "",
    catalogReference({ write: exampleLine }),
    "",
    "## Data dictionary",
    "",
    text
  ].join("\n");
}
function a2uiCatalog({ catalogId = CATALOG_ID, measures, capabilities, dictionary, manifest = MANIFEST, intro } = {}) {
  const data = dataOf({ measures, capabilities, dictionary });
  const names = data.names && (data.names.measures?.length || data.names.dimensions?.length) ? data.names : null;
  const components = catalogComponents(manifest);
  const schemas = { [DASHBOARD]: DASHBOARD_SCHEMA };
  for (const component of components) {
    schemas[component.name] = componentSchema(component, names);
  }
  const defs = names ? {
    Measure: { type: "string", enum: [...names.measures], description: "A measure of the data dictionary." },
    Dimension: { type: "string", enum: [...names.dimensions || [], ...names.attributes || []], description: "A dimension of the data dictionary." }
  } : void 0;
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: catalogId,
    protocolVersion: PROTOCOL_VERSION,
    title: "BI Components",
    description: "Charts, key figures, tables and filters answered by the engine of the application: the agent names measures and dimensions, the engine computes the figures.",
    catalogId,
    instructions: instructions(components, {
      text: data.text || DICTIONARY_SLOT,
      intro: intro || "Use this catalog to show figures: key figures, charts, tables and the filters that drive them."
    }),
    components: schemas,
    ...defs ? { $defs: defs } : {}
  };
}
var isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function a2uiSurfaces(messages) {
  const surfaces = {};
  for (const message of Array.isArray(messages) ? messages : [messages]) {
    if (!isObject(message)) {
      continue;
    }
    if (isObject(message.createSurface)) {
      const { surfaceId, catalogId, components = [] } = message.createSurface;
      surfaces[surfaceId] = { catalogId, components: /* @__PURE__ */ new Map() };
      components.forEach((component) => isObject(component) && surfaces[surfaceId].components.set(component.id, component));
    }
    if (isObject(message.updateComponents)) {
      const { surfaceId, components = [] } = message.updateComponents;
      surfaces[surfaceId] || (surfaces[surfaceId] = { catalogId: void 0, components: /* @__PURE__ */ new Map() });
      components.forEach((component) => isObject(component) && surfaces[surfaceId].components.set(component.id, component));
    }
    if (isObject(message.deleteSurface)) {
      delete surfaces[message.deleteSurface.surfaceId];
    }
  }
  return surfaces;
}
function item(component) {
  const props = {};
  let children = [];
  let text;
  for (const [key, value] of Object.entries(component)) {
    if (key === "id" || key === "component" || key.startsWith("@")) {
      continue;
    }
    if (key === "children" && Array.isArray(value)) {
      children = value.filter((child) => typeof child === "string");
    } else if (key === "child" && typeof value === "string") {
      children = [value];
    } else if (key === "text" && typeof value === "string") {
      text = value;
      props[key] = value;
    } else {
      props[key] = value;
    }
  }
  return { id: component.id, name: component.component, catalogId: component["@catalogId"], props, children, text };
}
function validateA2ui(messages, { catalogId = CATALOG_ID, surfaceId, root = "root", ...options } = {}) {
  const ours = /* @__PURE__ */ new Set([DASHBOARD, ...catalogComponents(options.manifest).map((component) => component.name)]);
  const result = { ok: true, errors: [], warnings: [], surfaces: {} };
  for (const [id, surface] of Object.entries(a2uiSurfaces(messages))) {
    if (surfaceId !== void 0 && id !== surfaceId) {
      continue;
    }
    const items = Array.from(surface.components.values()).map(item);
    const errors = [];
    for (const entry of items) {
      const from = entry.catalogId ?? surface.catalogId;
      if (from === catalogId && !ours.has(entry.name)) {
        errors.push({ code: "unknown-component", componentId: entry.id, message: `${entry.name} is not a component of this catalog: ${Array.from(ours).join(", ")}` });
      }
    }
    if (!surface.components.has(root)) {
      errors.push({ code: "shape", componentId: null, message: `the surface has no component with the id "${root}"` });
      result.surfaces[id] = { ok: false, errors, warnings: [], json: null };
    } else {
      const checked = validateTree(items, root, options);
      errors.push(...checked.errors);
      result.surfaces[id] = { ok: !errors.length, errors, warnings: checked.warnings, json: checked.json };
    }
    const surfaceOf = (problem) => ({ surfaceId: id, ...problem });
    result.errors.push(...result.surfaces[id].errors.map(surfaceOf));
    result.warnings.push(...result.surfaces[id].warnings.map(surfaceOf));
  }
  result.ok = !result.errors.length;
  return result;
}
function a2uiToDashboardJson(messages, { surfaceId, root = "root", manifest } = {}) {
  const surfaces = a2uiSurfaces(messages);
  const id = surfaceId ?? Object.keys(surfaces)[0];
  const surface = surfaces[id];
  if (!surface?.components.has(root)) {
    return null;
  }
  return treeToDashboardJson(Array.from(surface.components.values()).map(item), root, { manifest }).json;
}

export {
  PROTOCOL_VERSION,
  CATALOG_ID,
  DICTIONARY_SLOT,
  STATE_PATH,
  a2uiCatalog,
  a2uiSurfaces,
  validateA2ui,
  a2uiToDashboardJson
};
