// What a definition (src/registry.js) is given to draw: the `ctx` of option(answer, ctx) and of figure.html(figure,
// ctx). The same object in the page (src/components/echarts.js, with the colours of the theme and the selection of
// the page) and in the images of the outputs (src/outputs/chart_option.js, light colours, no selection). Every name
// here is public: a definition outside the library reads them. Pure module.
//
//   spec                 the query of the component, as asked
//   by                   the first dimension of by, or null: what a click filters on
//   attr(name)           an attribute as written, null when absent
//   label(column)        the name of a column for people: its label in the answer, else its name
//   formatOf(column)     the format of a column: format="..." of the tag, else the one of the answer
//   format(value, format, { compact })   a value as text, in the locale of the component
//   msg(key, params)     a text of the dictionary (src/i18n.js), in the language of the component
//   escape(text)         text for HTML: a tooltip formatter of ECharts writes HTML
//   selection            the values of by selected in the page, as text (none in an image)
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
  return {
    spec,
    by: splitList(attr('by'))[0] || null,
    attr,
    label: (column) => columnLabel(answer, column, { spec, lang }),
    formatOf: (column) => formatIn(attr('format'), answer, column),
    format: (value, format, more) => formatValue(value, format, { locale, ...more }),
    msg: (key, params) => msg(key, params, lang),
    escape: escapeHtml,
    selection,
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
