// <my-bubble-map measure="revenue, web_share" by="country">: a circle per value, sized by the first measure and
// coloured by the second. Where a circle stands: lat="..." lon="..." name two dimensions that hold coordinates; else
// the value of by is a country, placed at the centre of its largest polygon. Level html of BIComponents.define, the
// same geography as <my-choropleth-map> (geo.js); a click on a circle filters the page.
import { background, centreOf, isNumber, namesOf, paletteOf, pathOf, projectionFor, shapeOf } from './geo.js';

const WIDTH = 640;
const HEIGHT = 480;
const LARGEST = 46;

const CSS = `
  .map { display: block; width: 100%; height: auto; max-height: 30rem; }
  .map circle { stroke: var(--bic-bg, #fff); stroke-width: 1.5; fill-opacity: .85; outline: none; }
  .map circle:hover, .map circle:focus-visible { stroke: currentColor; }
  .map circle.selected { stroke: currentColor; stroke-width: 3; fill-opacity: 1; }
  .map circle.excluded { opacity: .3; }
  .map text { font: 600 11px/1 var(--bic-font, system-ui); fill: currentColor; paint-order: stroke; stroke: var(--bic-bg, #fff); stroke-width: 3px; pointer-events: none; }
  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1rem; font-size: .8125rem; color: var(--bic-muted, inherit); }
  .legend span { display: inline-flex; align-items: center; gap: .35rem; }
  .ramp { display: inline-block; width: 8rem; height: .5rem; border-radius: 1rem; background: linear-gradient(90deg, color-mix(in srgb, var(--bic-primary, #0e7490) 20%, var(--bic-bg, #fff)), var(--bic-primary, #0e7490)); }
  .missing { margin: .25rem 0 0; font-size: .8125rem; color: var(--bic-muted, inherit); }
`;

const split = (text) => String(text || '').split(',').map((part) => part.trim()).filter(Boolean);

function layout(answer, ctx, { width, height }) {
  const [size, color] = ctx.spec.measures;
  const by = ctx.by;
  const [lat, lon] = [ctx.attr('lat'), ctx.attr('lon')];
  const names = namesOf(ctx.attr('names'));
  const rows = (answer.rows || []).filter((row) => isNumber(row[size]) && row[size] > 0);
  const points = rows.map((row) => {
    const shape = lat && lon ? null : shapeOf(row[by], names);
    const where = lat && lon ? (isNumber(Number(row[lon])) && isNumber(Number(row[lat])) ? [Number(row[lon]), Number(row[lat])] : null) : shape ? centreOf(shape) : null;
    return { row, value: row[by], size: row[size], color: color ? row[color] : null, where };
  });
  const placed = points.filter((point) => point.where).sort((a, b) => b.size - a.size);
  const projection = projectionFor([], { width, height, pad: LARGEST, points: placed.map((point) => point.where) });
  const largest = Math.max(...placed.map((point) => point.size));
  const colors = placed.map((point) => point.color).filter(isNumber);
  const [low, high] = [Math.min(...colors), Math.max(...colors)];
  return {
    size, color, by, placed, missing: points.filter((point) => !point.where), path: pathOf(projection), projection,
    radius: (value) => Math.max(3, LARGEST * Math.sqrt(value / largest)),
    tone: (value) => (isNumber(value) ? (high > low ? (value - low) / (high - low) : 1) : null),
    low, high, largest,
  };
}

export default ({ attributes }) => ({
  tag: 'my-bubble-map',
  manifest: {
    kind: 'chart',
    summary: 'A map of Europe with a circle per value of by, sized by the first measure, coloured by the second if any. The values are countries, or lat and lon name dimensions with coordinates. A click on a circle filters the page.',
    example: '<my-bubble-map measure="revenue, web_share" by="country"></my-bubble-map>',
    requires: [['measure'], ['by']],
    attributes: {
      ...attributes.SHAPE_QUERY,
      measure: { ...attributes.measures, description: 'One or two measures: the size of the circles, then their colour (measure="revenue, web_share").' },
      by: { type: 'dimension', description: 'What a circle is: a country (France), or a place when lat and lon are given.' },
      lat: { type: 'dimension', description: 'A dimension that holds the latitude of each value of by (with lon).' },
      lon: { type: 'dimension', description: 'A dimension that holds the longitude of each value of by (with lat).' },
      names: { type: 'text', description: 'Values of by that are not English names of countries: names="Deutschland:Germany".' },
    },
  },
  query: {
    multi: true,
    check(attrs) {
      if (split(attrs.measure).length > 2) {
        throw Object.assign(new Error(`<my-bubble-map> takes two measures at most, the size then the colour: measure="${split(attrs.measure).slice(0, 2).join(', ')}".`), { code: 'invalid-value' });
      }
      if (Boolean(attrs.lat) !== Boolean(attrs.lon)) {
        throw Object.assign(new Error('<my-bubble-map>: lat and lon go together: lat="latitude" lon="longitude".'), { code: 'invalid-value' });
      }
    },
    // The coordinates are asked with the values: they are dimensions of the query
    spec(spec, attrs) {
      const extra = attrs.lat && attrs.lon ? [attrs.lat.trim(), attrs.lon.trim()] : [];
      return extra.length ? { ...spec, dimensions: [...(spec.dimensions || []), ...extra] } : spec;
    },
  },
  html: {
    css: CSS,
    render(answer, ctx) {
      const { size, color, by, placed, missing, path, projection, radius, tone, low, high, largest } = layout(answer, ctx, { width: WIDTH, height: HEIGHT });
      const colors = paletteOf(ctx, { image: false });
      const selection = ctx.selectionOf(by);
      const [sizeFormat, colorFormat] = [ctx.formatOf(size), color ? ctx.formatOf(color) : null];
      const circles = placed.map((point) => {
        const [x, y] = projection(point.where);
        const state = ctx.rowState(by, point.value);
        const className = state.checked ? 'selected' : state.excluded && selection.values.length ? 'excluded' : '';
        const t = tone(point.color);
        const text = [`${point.value}`, `${ctx.label(size)}: ${ctx.format(point.size, sizeFormat)}`, color ? `${ctx.label(color)}: ${ctx.format(point.color, colorFormat)}` : null].filter(Boolean).join('\n');
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius(point.size).toFixed(1)}" class="${className}" style="fill: ${t === null ? colors.primary : colors.ramp(t)}" data-value="${ctx.escape(JSON.stringify(point.value))}" tabindex="0" role="button" aria-pressed="${state.checked}" aria-label="${ctx.escape(text.replace(/\n/g, ', '))}"><title>${ctx.escape(text)}</title></circle>
          <text x="${x.toFixed(1)}" y="${(y + radius(point.size) + 11).toFixed(1)}" text-anchor="middle">${ctx.escape(String(point.value))}</text>`;
      }).join('');
      return `
        <svg class="map" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="group" aria-label="${ctx.escape(`${ctx.label(size)} by ${ctx.label(by)}`)}">
          ${background(path, { fill: colors.land, stroke: colors.border })}
          ${circles}
        </svg>
        <div class="legend">
          ${placed.length ? `<span>${ctx.escape(`Area: ${ctx.label(size)} (largest ${ctx.format(largest, sizeFormat, { compact: true })})`)}</span>` : ''}
          ${color && isNumber(low) ? `<span>${ctx.escape(ctx.format(low, colorFormat))} <i class="ramp"></i> ${ctx.escape(`${ctx.format(high, colorFormat)} ${ctx.label(color)}`)}</span>` : ''}
        </div>
        ${missing.length ? `<p class="missing">No place for: ${missing.map((point) => ctx.escape(String(point.value))).join(', ')}</p>` : ''}
      `;
    },
  },
  // No image of its own: a table of its values in every output (the default of the level html would refuse them)
  outputs: {
    verdicts: (attrs, { pass, simplified, refused }) => ({
      email: simplified('is written as a table of its values in an email'),
      teams: simplified('is written as a table of its values in Teams'),
      slack: simplified('is written as a table of its values in Slack'),
      google_chat: simplified('is written as a table of its values in Google Chat'),
      xlsx: pass,
      png: refused('is drawn by the live page only: <output-png> cannot draw it'),
    }),
  },
});
