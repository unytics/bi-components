// PROTOTYPE (branch claude/proto-two-types): a definition of the short shape (src/definition_shape.js), type echarts
// or element, turned into the levels the library draws with today. A real version would draw the two types directly
// and drop the five levels; this module shows the API end to end without rewriting the classes.
//
//   echarts                         -> option(answer, ctx): render(data, ctx), the option; maps registered
//   element, query: false           -> compose: render(data, ctx), the HTML of other tags (uses: the tags)
//   element, mount / update         -> mount: a class made from them (src/components/element_type.js)
//   element of kind value           -> figure: the value, its comparison and its trend computed
//   element                         -> html: render(data, ctx), HTML laid over what is shown (morph)
//
// What render(data, ctx) is given:
//   data  { attrs, rows, value, measure, measures, by, answer, extras }   (element of a query, echarts)
//         { attrs, value, text, comparison, trend, measure, title, rule }  (element of kind value)
//         { attrs, view, page, filters, dateRange, options }               (element with query: false)
//   ctx   { format(value, column or { column, compact }), label(column), msg(key, params), escape(text), colors,
//           selected(value) } and, per type: selectable, legend, width, printing (echarts); stateOf(value), view
//           (element); capabilities(), lang (composition)
// Pure module: no DOM.
import { fromShape, typedAttributes } from './definition_shape.js';

// The keys a definition of the short shape may have beside its data
const CODE_KEYS = {
  echarts: ['render', 'maps', 'describe', 'outputs'],
  element: ['render', 'css', 'mount', 'update', 'unmount', 'actions', 'escape', 'describe', 'outputs', 'title'],
};

// Registers the maps of an echarts definition (maps: { name: GeoJSON }) on the ECharts that draws it: the page's, or
// the one of the outputs
export function registerMaps(echarts, definition) {
  for (const [name, geo] of Object.entries(definition?.maps || {})) {
    if (!echarts.getMap?.(name)) {
      echarts.registerMap(name, geo);
    }
  }
}

const written = (attributes, get) => Object.fromEntries(Object.keys(attributes).map((name) => [name, get(name)]).filter(([, value]) => value !== null));

// What render reads of an answer: the rows, the names of the measure and of by, the value of the one measure
function answerData(manifest, answer, ctx) {
  const measures = ctx.spec?.measures ?? [];
  const measure = measures[0] ?? null;
  const rows = answer.rows || [];
  return {
    attrs: typedAttributes(manifest.attributes, written(manifest.attributes, ctx.attr)),
    rows,
    value: measure !== null ? rows[0]?.[measure] ?? null : null,
    measure,
    measures,
    by: ctx.by,
    answer,
    extras: answer.extras || ctx.extras || {},
  };
}

// The ctx render is given: few names, the format of a column by its name
function smallContext(ctx, measure) {
  const selection = (ctx.selection || []).map(String);
  return {
    // format(value), format(value, 'orders'), format(value, { compact: true }), format(value, { column, compact })
    format: (value, options = {}) => {
      const { column = measure, ...more } = typeof options === 'string' ? { column: options } : options;
      return ctx.format(value, column === null ? undefined : ctx.formatOf(column), more);
    },
    label: ctx.label,
    msg: ctx.msg,
    escape: ctx.escape,
    colors: ctx.colors,
    mix: ctx.mix,
    selection,
    selected: (value) => selection.includes(String(value)),
  };
}

function echartsLevel(definition) {
  return {
    level: 'option',
    option(answer, ctx) {
      const data = answerData(definition.manifest, answer, ctx);
      // A click on a mark named by a value of by filters the page on it (a bar, a region of a map): render may say
      // otherwise with ctx.selectable
      if (data.by) {
        ctx.selectable(new Map(data.rows.map((row) => [String(row[data.by]), row[data.by]])));
      }
      return definition.render(data, {
        ...smallContext(ctx, data.measure),
        selectable: ctx.selectable, legend: ctx.legend, color: ctx.color, fade: ctx.fade,
        printing: ctx.printing, width: ctx.width, locale: ctx.locale, send: ctx.send,
      });
    },
  };
}

function composeLevel(definition) {
  return {
    level: 'compose',
    requires: definition.uses ?? definition.requires,
    escape: definition.escape,
    compose: {
      css: definition.css,
      scope: definition.scope,
      template(attrs, ctx) {
        const data = { attrs: typedAttributes(definition.manifest.attributes, attrs), view: ctx.view, page: ctx.page, filters: ctx.filters, dateRange: ctx.dateRange, options: ctx.options };
        return definition.render(data, { msg: ctx.msg, escape: ctx.escape, lang: ctx.lang, capabilities: ctx.capabilities });
      },
    },
  };
}

function figureLevel(definition) {
  return {
    level: 'figure',
    figure: {
      css: definition.css,
      html(figure, ctx) {
        const data = {
          attrs: typedAttributes(definition.manifest.attributes, written(definition.manifest.attributes, ctx.attr)),
          value: figure.raw, text: figure.value, comparison: figure.change, trend: figure.trend,
          measure: figure.measure, title: figure.title, rule: figure.rule,
        };
        return definition.render(data, smallContext(ctx, figure.measure));
      },
    },
  };
}

function htmlLevel(definition) {
  return {
    level: 'html',
    html: {
      css: definition.css,
      actions: definition.actions,
      title: definition.title,
      morph: true,
      render(answer, ctx) {
        const data = answerData(definition.manifest, answer, ctx);
        return definition.render(data, {
          ...smallContext(ctx, data.measure),
          stateOf: (value, dimension = data.by) => ctx.rowState(dimension, value),
          view: ctx.view,
        });
      },
    },
  };
}

// A definition of the short shape -> the definition the registry keeps: its data turned into manifest and query, its
// drawing into one level. `shared`: BIComponents.attributes. builtin: a declaration of the library (no drawing yet).
export function fromType(definition, shared, { builtin = false } = {}) {
  const { tag, type } = definition;
  const { manifest, query } = fromShape(definition, shared, { builtin });
  const allowed = new Set(['tag', 'type', 'kind', 'summary', 'example', 'attributes', 'check', 'query', 'uses', 'scope', ...CODE_KEYS[type]]);
  const unknown = Object.keys(definition).filter((key) => !allowed.has(key));
  if (unknown.length) {
    throw new TypeError(`BIComponents.define: <${tag}> of type ${type} has no ${unknown.join(', ')}: it takes ${Array.from(allowed).join(', ')}.`);
  }
  const base = { tag, type, manifest, query, ...(definition.describe ? { describe: definition.describe } : {}), ...(definition.outputs ? { outputs: definition.outputs } : {}) };
  if (builtin) {
    // The drawing comes later (drawBuiltin): only the level is known
    return { ...base, level: levelOfType(definition, manifest, query), ...(definition.uses ? { requires: definition.uses } : {}), ...(definition.escape ? { escape: definition.escape } : {}), ...(definition.maps ? { maps: definition.maps } : {}) };
  }
  return { ...base, ...drawingOf({ ...definition, manifest, query }) };
}

// The level a definition of the short shape draws at
function levelOfType(definition, manifest, query) {
  if (definition.type === 'echarts') {
    return 'option';
  }
  if (query.none) {
    return 'compose';
  }
  if (definition.mount || definition.update) {
    return 'mount';
  }
  return manifest.kind === 'value' ? 'figure' : 'html';
}

// What draws a definition of the short shape: { level, <level>: ... } (and maps, requires, escape)
export function drawingOf(definition) {
  const { type } = definition;
  if (type === 'echarts') {
    if (typeof definition.render !== 'function') {
      throw new TypeError(`BIComponents.define: <${definition.tag}> of type echarts needs render(data, ctx), that returns an ECharts option.`);
    }
    return { ...echartsLevel(definition), ...(definition.maps ? { maps: definition.maps } : {}) };
  }
  const level = levelOfType(definition, definition.manifest, definition.query);
  if (level === 'mount') {
    if (typeof definition.update !== 'function' && typeof definition.render !== 'function') {
      throw new TypeError(`BIComponents.define: <${definition.tag}> with mount needs update(el, data, ctx), or render(data, ctx).`);
    }
    return { level, mount: { mount: definition.mount, update: definition.update, unmount: definition.unmount, render: definition.render, css: definition.css, actions: definition.actions } };
  }
  if (typeof definition.render !== 'function') {
    throw new TypeError(`BIComponents.define: <${definition.tag}> of type element needs render(data, ctx), that returns HTML; or mount(el, ctx) and update(el, data, ctx) for a library that builds its own DOM.`);
  }
  return level === 'compose' ? composeLevel(definition) : level === 'figure' ? figureLevel(definition) : htmlLevel(definition);
}

export { answerData, smallContext };
