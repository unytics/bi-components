// <my-beeswarm measure="revenue" by="country" time="day">: one dot per day (or week, month) and value of by, on a line
// per value: the spread of a measure, which a bar of its total hides. ECharts has no beeswarm; Observable Plot (ISC)
// draws it with its dodge transform. An element: render runs in the page only and returns the SVG Plot builds (a
// Node), each dot with data-value so that a click filters the page on its value of by.
// The outputs draw bars of the median per value (outputs.block, shape horizontal-bars).
import * as Plot from '../vendor/plot.js';

const GRAINS = ['day', 'week', 'month'];
const DATE = 'date';
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const CSS = `
  .swarm svg { display: block; width: 100%; height: auto; overflow: visible; font: 12px var(--bic-font, system-ui); }
  .swarm circle[data-value] { outline: none; }
  .swarm circle[data-value]:hover { stroke: currentColor; }
  .swarm circle.excluded { opacity: .2; }
  .note { margin: .25rem 0 0; font-size: .8125rem; color: var(--bic-muted, inherit); }
`;

function median(values) {
  const sorted = values.filter(isNumber).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length ? (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2) : null;
}

// The values of by, the biggest median first
function lanes(rows, by, measure) {
  const groups = new Map();
  for (const row of rows) {
    const key = row[by];
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(row[measure]);
  }
  return Array.from(groups, ([value, values]) => ({ value, median: median(values), count: values.length })).sort((a, b) => b.median - a.median);
}

export default () => ({
  tag: 'my-beeswarm',
  type: 'element',
  kind: 'chart',
  summary: 'The spread of a measure: one dot per period (time="day", week or month) on a line per value of by, the median marked. A click on a dot filters the page on its value of by.',
  example: '<my-beeswarm measure="revenue" by="country" time="day"></my-beeswarm>',
  attributes: {
    measure: { required: true },
    by: { required: true },
    // A name of the library written with its type: it replaces that attribute, and says what it is here
    time: { type: 'enum', values: GRAINS, default: 'day', description: 'What a dot is: the measure of a day (the default), a week or a month.' },
    height: {},
  },
  // What it cannot draw, as data: the validators (JavaScript and Python) read the same rules
  check: [{ if: { time: ['count>0', `not matches ^(${GRAINS.join('|')})$`] }, code: 'invalid-value', message: '<my-beeswarm>: time is day, week or month, not "{time}".' }],
  // A dot per period and value: the query is a time series by the dimension
  query: { spec: (spec, attrs) => ({ ...spec, date_granularity: attrs.time || 'day', sort_by: null, sort_ascending: null }) },
  css: CSS,

  render({ rows: all, measure, by, attrs }, { format, label, stateOf, selection }) {
    const rows = all.filter((row) => isNumber(row[measure]));
    const order = lanes(rows, by, measure);
    const radius = rows.length > 400 ? 2.6 : 3.5;
    const plot = Plot.plot({
      width: 640,
      height: Math.max(160, 30 + order.length * 70),
      marginLeft: 90,
      marginRight: 20,
      style: { background: 'transparent', color: 'currentColor' },
      x: { label: label(measure), grid: true, tickFormat: (value) => format(value, { compact: true }) },
      fy: { label: null, domain: order.map((lane) => lane.value), tickFormat: (value) => String(value) },
      marks: [
        Plot.dot(rows, Plot.dodgeY('middle', { x: measure, fy: by, r: radius })),
        Plot.tickX(order, { x: 'median', fy: 'value', stroke: 'currentColor', strokeWidth: 2, insetTop: 6, insetBottom: 6 }),
      ],
    });
    // Plot binds each dot to the index of its row: the dot gets its value of by, its colour and its text
    for (const circle of plot.querySelectorAll('circle')) {
      const row = rows[circle.__data__];
      if (!row) {
        continue;
      }
      const state = stateOf(row[by]);
      circle.setAttribute('data-value', JSON.stringify(row[by]));
      circle.setAttribute('style', `fill: ${state.checked ? 'var(--bic-accent, #e63e0c)' : 'var(--bic-primary, #0e7490)'}; fill-opacity: .75; stroke: none`);
      circle.setAttribute('class', state.excluded && selection.length ? 'excluded' : '');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = `${row[by]} · ${String(row[DATE] ?? '').slice(0, 10)}: ${format(row[measure])}`;
      circle.append(title);
    }
    const note = document.createElement('p');
    note.className = 'note';
    note.textContent = `One dot per ${attrs.time}; the bar is the median.`;
    const swarm = document.createElement('div');
    swarm.className = 'swarm';
    swarm.append(plot, note);
    return swarm;
  },

  outputs: {
    verdicts: {
      email: { simplified: 'is drawn as bars of the median of each value in an email' },
      png: { simplified: 'is drawn as bars of the median of each value' },
      xlsx: 'pass',
      // {channel}: the name of each channel
      '*': { simplified: 'is drawn as bars of the median of each value in {channel}' },
      google_chat: { simplified: 'is drawn as text bars of the median of each value in Google Chat' },
    },
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const order = lanes((answer.rows || []).filter((row) => isNumber(row[measure])), ctx.by, measure);
      return {
        categories: order.map((lane) => ctx.labelText(lane.value)),
        series: [{ name: `${ctx.label(measure)} (median per ${ctx.attr('time') || 'day'})`, kind: 'main', values: order.map((lane) => (isNumber(lane.median) ? Math.round(lane.median) : null)), format: ctx.formatOf(measure) }],
      };
    },
  },
});
