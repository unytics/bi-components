// What a definition (src/registry.js) is given to draw: the `data` and the `ctx` of render(data, ctx), for both types.
// The same objects in the page (src/components/echarts.js and element.js, with the colours of the theme and the
// selection of the page) and in the images of the outputs (src/outputs/chart_option.js, light colours, no
// selection). Every name here is public: a definition outside the library reads them. Pure module.
//
// data (renderData): its answer, read
//   rows                 the rows of the answer, by the names of its columns
//   measure, measures    the name of the (first) measure, of every measure: the columns of rows that hold them
//   by                   the name of the first dimension of by, or null
//   value, text          the value of the measure in the first row, and as text in its format
//   attrs                its attributes, typed: a number, true / false, a list (measures, dimensions), else a text;
//                        the default of the definition when not written
//   answer, extras       the answer as the engine gave it, and the answers of query.extras by name
//
// ctx
//   format(value)        a value as text, in the format of the measure; format(value, 'orders') in that of a column;
//                        format(value, { compact: true }), format(value, { column, compact }); format(value, 'pct')
//                        in a format; the locale of the component
//   label(column)        the name of a column for people: its label in the answer, else its name
//   formatOf(column)     the format of a column: format="..." of the tag, else the one of the answer
//   msg(key, params)     a text of the dictionary (src/i18n.js), in the language of the component
//   escape(text)         text for HTML: a tooltip formatter of ECharts writes HTML
//   selection            the values of by selected in the page, as text (none in an image)
//   selected(value)      is the value of by selected in the page
//   spec                 the query of the component, as asked
//   attr(name)           an attribute as written, null when absent
//   selectable(values, { index })  a click on a mark filters by on values.get(label) (index: the item of an
//                        array value that holds the label)
//   selectionOf(dimension)  the values of another dimension selected in the page (the one of a legend)
//   legend(values, dimension)  a click on an item of the legend filters dimension on values.get(name), instead of
//                        hiding its series
//   colors               { palette, text, background, primary, accent, success, error } of the theme
//   color(color, fallback)  a colour written by the author, var(--name) read from the page (fallback without a page)
//   fade(color, alpha), mix(t, from, to)   colours computed from those
//   printing             true when drawn for paper or an image
//   width                the width of the chart in pixels (600 without a page)
//   locale               the locale of its numbers and dates
//   send(type, detail)   an event from the element, that bubbles out of its shadow root
import { escapeHtml, formatValue, parseFormat, columnLabel } from './format.js';
import { formatOf as answerFormat } from './answer.js';
import { msg } from './i18n.js';
import { splitList } from './query_spec.js';
import { namesMeasure } from './components/series.js';
import { typedAttributes } from './definition_shape.js';

// format="eur, margin_rate:pct": the format of a column, else the one of the tag, else the answer's
export function formatIn(written, answer, name) {
  const { shared, entries } = parseFormat(written);
  const own = entries.find((entry) => entry.format !== null && namesMeasure(entry.column, name));
  return own?.format ?? shared ?? answerFormat(answer, name) ?? undefined;
}

// '#0e7490' or 'rgba(14, 116, 144, 1)' -> [r, g, b, a]
function channels(color) {
  const text = String(color).trim();
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].replace(/./g, (digit) => digit + digit) : hex[1];
    return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)).concat(1);
  }
  const rgb = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (rgb) {
    const [r, g, b, a = 1] = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [r, g, b, a];
  }
  return null;
}
const rgba = ([r, g, b, a]) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`;

// The colours of a definition without ECharts at hand (an image drawn in Node): ECharts' own in the page
export const pureColors = {
  fade: (color, alpha) => {
    const parts = channels(color);
    return parts ? rgba([...parts.slice(0, 3), alpha]) : color;
  },
  mix: (t, from, to) => {
    const [a, b] = [channels(from), channels(to)];
    return a && b ? rgba(a.map((value, index) => value + (b[index] - value) * t)) : to;
  },
};

// The attributes of a tag as written ({ name: value }), read as getAttribute reads them: null when absent
export const attrOf = (attrs = {}) => (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null);

// answer: { columns, rows, meta }; attr(name): an attribute of the component; the rest says where it is drawn
export function optionContext(answer, {
  spec, attr, locale = 'en', lang = 'en', printing = false, colors = null, selection = [], selectable = () => {}, fade = pureColors.fade, mix = pureColors.mix,
  selectionOf = () => [], legend = () => {}, color = (written, fallback) => (String(written).startsWith('var(') ? fallback : written), width = 600, send = () => {},
}) {
  const formatOf = (column) => formatIn(attr('format'), answer, column);
  const measure = spec?.measures?.[0] ?? null;
  const columns = new Set([...(answer?.columns || []).map((column) => column?.name), ...(spec?.measures || []), ...(spec?.dimensions || [])]);
  const texts = selection.map(String);
  return {
    spec,
    by: splitList(attr('by'))[0] || null,
    attr,
    label: (column) => columnLabel(answer, column, { spec, lang }),
    formatOf,
    // format(value): the format of the measure; format(value, column), format(value, { column, compact }), or a format
    format(value, ...how) {
      const [first, more] = how;
      if (!how.length || (first && typeof first === 'object')) {
        const { column = measure, ...options } = first || {};
        return formatValue(value, column === null ? undefined : formatOf(column), { locale, ...options });
      }
      const format = typeof first === 'string' && columns.has(first) ? formatOf(first) : first;
      return formatValue(value, format, { locale, ...more });
    },
    msg: (key, params) => msg(key, params, lang),
    escape: escapeHtml,
    selection,
    selected: (value) => texts.includes(String(value)),
    selectable,
    selectionOf,
    legend,
    colors,
    color,
    fade,
    mix,
    printing,
    width,
    locale,
    send,
  };
}

// The data of render(data, ctx): the answer read (see above). `attributes`: those of its manifest, to type them;
// `written`: every attribute of the tag as written (param-* too), else those of the manifest read with ctx.attr
export function renderData(answer, ctx, attributes = {}, written = null) {
  const spec = ctx.spec || {};
  const measures = spec.measures ?? [];
  const measure = measures[0] ?? null;
  const rows = answer?.rows || [];
  const value = measure !== null ? rows[0]?.[measure] ?? null : null;
  const attrs = written ?? Object.fromEntries(Object.keys(attributes).map((name) => [name, ctx.attr(name)]).filter(([, one]) => one !== null));
  return {
    rows,
    measure,
    measures,
    by: ctx.by,
    value,
    text: measure !== null && value !== null ? ctx.format(value) : null,
    attrs: typedAttributes(attributes, attrs),
    answer,
    extras: answer?.extras || {},
  };
}

// The option of a definition of type echarts: render(data, ctx). A click on a mark named by a value of by filters the
// page on it (a bar, a region of a map); render may say otherwise with ctx.selectable.
export function echartsOption(definition, answer, ctx, written = null) {
  const data = renderData(answer, ctx, definition.manifest.attributes, written);
  if (data.by) {
    ctx.selectable(new Map(data.rows.map((row) => [String(row[data.by]), row[data.by]])));
  }
  return definition.render(data, ctx);
}

// Registers the maps of a definition of type echarts (maps: { name: GeoJSON }) on the ECharts that draws it: the
// page's, or the one of the outputs
export function registerMaps(echarts, definition) {
  for (const [name, geo] of Object.entries(definition?.maps || {})) {
    if (!echarts.getMap?.(name)) {
      echarts.registerMap(name, geo);
    }
  }
}
