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
} from "./host-5GIENBCU.js";
import {
  MANIFEST
} from "./host-IE6K6DCB.js";

// packages/json-render/index.js
import { z } from "zod";
var STATE_PATH = "/dashboard";
var LISTS = /* @__PURE__ */ new Set(["measures", "dimensions", "formats"]);
function propSchema(prop, names) {
  const { definition } = prop;
  let schema;
  if (definition.type === "boolean") {
    schema = z.boolean();
  } else if (definition.type === "integer") {
    schema = z.number().int();
  } else if (definition.type === "enum" && !definition.list) {
    schema = z.union([z.enum(definition.values), z.literal(true)]);
  } else if (TEXT_OR_NUMBER.has(definition.type) && !definition.list) {
    schema = z.union([z.string(), z.number()]);
  } else {
    const one = names?.[definition.type] ?? z.string();
    schema = LISTS.has(definition.type) || definition.list ? z.union([one, z.array(one).min(1)]) : one;
  }
  return schema.nullish().describe(prop.description);
}
function biComponents({ measures, capabilities, dictionary, manifest = MANIFEST } = {}) {
  const data = dataOf({ measures, capabilities, dictionary });
  let names = null;
  if (data.names?.measures?.length) {
    const measure = z.enum(data.names.measures);
    const dimensionNames = [...data.names.dimensions || [], ...data.names.attributes || []];
    const dimension = dimensionNames.length ? z.enum(dimensionNames) : z.string();
    names = { measure, measures: measure, dimension, dimensions: dimension };
  }
  const definitions = {
    [DASHBOARD]: {
      props: z.object({
        title: z.string().nullish().describe("A title above the dashboard."),
        columns: z.number().int().min(1).max(4).nullish().describe("Lay the children out in a grid of this many columns (1).")
      }),
      slots: ["default"],
      events: ["filterChange"],
      description: `The components of BI Components connected to the engine of the application: put the charts, key figures, tables and filters of a dashboard in its children. Filters in it filter every component in it. Emits "filterChange" when the viewer filters, after writing { filters, dateRange, options } to the state at ${STATE_PATH}.`
    }
  };
  for (const component of catalogComponents(manifest)) {
    const shape = {};
    for (const prop of component.props) {
      shape[prop.name] = propSchema(prop, names);
    }
    if (component.params) {
      shape[PARAMS_PROP] = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).nullish().describe('Anything else the engine understands: { "scope": "like_for_like" }.');
    }
    shape[SPAN_PROP] = z.number().int().min(1).max(4).nullish().describe("In a Dashboard of several columns: how many this component takes.");
    definitions[component.name] = {
      props: z.object(shape),
      description: `${component.summary} Example props: ${JSON.stringify(component.example)}`
    };
  }
  return definitions;
}
function biRules({ measures, capabilities, dictionary, reference = false } = {}) {
  const data = dataOf({ measures, capabilities, dictionary });
  return [
    ...RULES,
    "Leave out a prop you do not need.",
    ...reference ? [`The components of BI Components:
${catalogReference({ write: (component, props) => JSON.stringify({ type: component.name, props }) })}`] : [],
    `Data dictionary:
${data.text || "No dictionary was given."}`
  ];
}
var isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function items(spec) {
  return Object.entries(isObject(spec?.elements) ? spec.elements : {}).map(([id, element]) => {
    const props = isObject(element?.props) ? element.props : {};
    const text = [props.text, props.content, props.label].find((value) => typeof value === "string");
    return {
      id,
      name: element?.type,
      props,
      children: Array.isArray(element?.children) ? element.children.filter((child) => typeof child === "string") : [],
      text
    };
  });
}
function validateSpec(spec, options = {}) {
  if (!isObject(spec) || typeof spec.root !== "string" || !isObject(spec.elements)) {
    return { ok: false, errors: [{ code: "shape", componentId: null, message: "a spec is { root, elements }" }], warnings: [], json: null };
  }
  return validateTree(items(spec), spec.root, options);
}
function specToDashboardJson(spec, { manifest } = {}) {
  if (!isObject(spec) || !isObject(spec.elements)) {
    return null;
  }
  return treeToDashboardJson(items(spec), spec.root, { manifest }).json;
}

export {
  STATE_PATH,
  biComponents,
  biRules,
  validateSpec,
  specToDashboardJson
};
