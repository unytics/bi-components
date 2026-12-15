// BI Components as a json-render catalog: the components of a dashboard answered by the engine of the
// application. The agent names measures and dimensions in a spec; the engine computes the figures.
//
//   import { defineCatalog } from '@json-render/core';
//   import { schema } from '@json-render/react/schema';
//   import { biComponents, biRules, validateSpec } from 'bi-components/json-render';
//
//   const catalog = defineCatalog(schema, { components: { ...biComponents({ measures }), ...yourComponents } });
//   const system = catalog.prompt({ customRules: biRules({ measures }) });
//   const { ok, errors } = validateSpec(spec, { measures });     // errors: [{ componentId, message }]
//
// bi-components/json-render/react has the registry (the React wrappers of bi-components/react) and biCatalog,
// the two above in one call. This module needs zod (4), and nothing of json-render: the definitions are plain
// objects that defineCatalog takes.
//
// A spec:
//   { "root": "dashboard", "elements": {
//       "dashboard": { "type": "Dashboard", "props": { "columns": 2 }, "children": ["revenue", "by_country"] },
//       "revenue": { "type": "ScoreCard", "props": { "measure": "revenue", "compare": "year" }, "children": [] },
//       "by_country": { "type": "BarChart", "props": { "measure": "revenue", "by": "country" }, "children": [] } } }
import { z } from 'zod';
import { MANIFEST } from '../../src/manifest.js';
import {
  DASHBOARD, PARAMS_PROP, RULES, SPAN_PROP, TEXT_OR_NUMBER, catalogComponents, catalogReference, dataOf, problemsText, treeToDashboardJson, validateTree,
} from '../catalog_core.js';

export { problemsText, DASHBOARD };

// Where the Dashboard writes its state ({ filters, dateRange, options }) before it emits "filterChange"
export const STATE_PATH = '/dashboard';

const LISTS = new Set(['measures', 'dimensions', 'formats']);

// The Zod schema of a prop. Optional, and nullable: a model writing structured outputs gives null for a prop
// it does not set. With a dictionary, a measure or a dimension is one of its names.
function propSchema(prop, names) {
  const { definition } = prop;
  let schema;
  if (definition.type === 'boolean') {
    schema = z.boolean();
  }
  else if (definition.type === 'integer') {
    schema = z.number().int();
  }
  else if (definition.type === 'enum' && !definition.list) {
    // true: the attribute written alone (stacked, labels, compare: their default)
    schema = z.union([z.enum(definition.values), z.literal(true)]);
  }
  else if (TEXT_OR_NUMBER.has(definition.type) && !definition.list) {
    schema = z.union([z.string(), z.number()]);
  }
  else {
    const one = names?.[definition.type] ?? z.string();
    schema = LISTS.has(definition.type) || definition.list ? z.union([one, z.array(one).min(1)]) : one;
  }
  return schema.nullish().describe(prop.description);
}

// The json-render definitions of the components: { Dashboard: { props, slots, description }, BarChart: ... }.
// options: measures | capabilities | dictionary (with them, measure and dimension props take these names only).
export function biComponents({ measures, capabilities, dictionary, manifest = MANIFEST } = {}) {
  const data = dataOf({ measures, capabilities, dictionary });
  let names = null;
  if (data.names?.measures?.length) {
    const measure = z.enum(data.names.measures);
    const dimensionNames = [...(data.names.dimensions || []), ...(data.names.attributes || [])];
    const dimension = dimensionNames.length ? z.enum(dimensionNames) : z.string();
    names = { measure, measures: measure, dimension, dimensions: dimension };
  }
  const definitions = {
    [DASHBOARD]: {
      props: z.object({
        title: z.string().nullish().describe('A title above the dashboard.'),
        columns: z.number().int().min(1).max(4).nullish().describe('Lay the children out in a grid of this many columns (1).'),
      }),
      slots: ['default'],
      events: ['filterChange'],
      description: `The components of BI Components connected to the engine of the application: put the charts, key figures, tables and filters of a dashboard in its children. Filters in it filter every component in it. Emits "filterChange" when the viewer filters, after writing { filters, dateRange, options } to the state at ${STATE_PATH}.`,
    },
  };
  for (const component of catalogComponents(manifest)) {
    const shape = {};
    for (const prop of component.props) {
      shape[prop.name] = propSchema(prop, names);
    }
    if (component.params) {
      shape[PARAMS_PROP] = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).nullish().describe('Anything else the engine understands: { "scope": "like_for_like" }.');
    }
    shape[SPAN_PROP] = z.number().int().min(1).max(4).nullish().describe('In a Dashboard of several columns: how many this component takes.');
    definitions[component.name] = {
      props: z.object(shape),
      description: `${component.summary} Example props: ${JSON.stringify(component.example)}`,
    };
  }
  return definitions;
}

// The custom rules for catalog.prompt(): how to place the components, and the data dictionary.
// reference: true adds the reference of every prop (the prompt of json-render lists the props already).
export function biRules({ measures, capabilities, dictionary, reference = false } = {}) {
  const data = dataOf({ measures, capabilities, dictionary });
  return [
    ...RULES,
    'Leave out a prop you do not need.',
    ...(reference ? [`The components of BI Components:\n${catalogReference({ write: (component, props) => JSON.stringify({ type: component.name, props }) })}`] : []),
    `Data dictionary:\n${data.text || 'No dictionary was given.'}`,
  ];
}

// ---------------------------------------------------------------------------
// A spec -> the JSON form of the tags, and the validator
// ---------------------------------------------------------------------------

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function items(spec) {
  return Object.entries(isObject(spec?.elements) ? spec.elements : {}).map(([id, element]) => {
    const props = isObject(element?.props) ? element.props : {};
    const text = [props.text, props.content, props.label].find((value) => typeof value === 'string');
    return {
      id,
      name: element?.type,
      props,
      children: Array.isArray(element?.children) ? element.children.filter((child) => typeof child === 'string') : [],
      text,
    };
  });
}

// Checks a spec of json-render: the elements of this catalog with the validator of the library, each problem
// with the key of its element (componentId). Elements of other catalogs (a Card, a Stack) are left to theirs;
// what they hold is checked. options: measures | capabilities | dictionary.
// Returns { ok, errors, warnings, json }.
export function validateSpec(spec, options = {}) {
  if (!isObject(spec) || typeof spec.root !== 'string' || !isObject(spec.elements)) {
    return { ok: false, errors: [{ code: 'shape', componentId: null, message: 'a spec is { root, elements }' }], warnings: [], json: null };
  }
  return validateTree(items(spec), spec.root, options);
}

// The JSON form of the tags of a spec ({ dashboard: [...] }): what embedDashboard or dashboardToHtml take
export function specToDashboardJson(spec, { manifest } = {}) {
  if (!isObject(spec) || !isObject(spec.elements)) {
    return null;
  }
  return treeToDashboardJson(items(spec), spec.root, { manifest }).json;
}
