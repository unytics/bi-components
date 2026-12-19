// <my-choropleth-map measure="revenue" by="country">: the countries coloured by a measure. Level html of
// BIComponents.define: render writes SVG from the answer, and each country of the answer carries data-value, so the
// library filters the page on a click (Ctrl / Cmd + click keeps only it) as it does for its own components.
// outputs.svg draws the same map for the email and the PNG; Slack and Teams get bars of the values.
import { background, isNumber, namesOf, paletteOf, pathOf, projectionFor, shapeOf } from './geo.js';

const WIDTH = 640;
const HEIGHT = 480;

const CSS = `
  .map { display: block; width: 100%; height: auto; max-height: 30rem; }
  .map path[data-value] { stroke: var(--bic-bg, #fff); stroke-width: 1; transition: opacity .15s; outline: none; }
  .map path[data-value]:hover, .map path[data-value]:focus-visible { stroke: currentColor; stroke-width: 1.5; }
  .map path.selected { stroke: currentColor; stroke-width: 2.5; }
  .map path.excluded { opacity: .3; }
  .map text { font: 600 11px/1 var(--bic-font, system-ui); fill: currentColor; paint-order: stroke; stroke: var(--bic-bg, #fff); stroke-width: 3px; pointer-events: none; }
  .legend { display: flex; align-items: center; gap: .5rem; font-size: .8125rem; color: var(--bic-muted, inherit); }
  .ramp { flex: 0 1 12rem; height: .5rem; border-radius: 1rem; background: linear-gradient(90deg, color-mix(in srgb, var(--bic-primary, #0e7490) 20%, var(--bic-bg, #fff)), var(--bic-primary, #0e7490)); }
  .missing { margin: .25rem 0 0; font-size: .8125rem; color: var(--bic-muted, inherit); }
`;

// What both drawings need: the values matched to their shapes, the projection, the colour of each value
function layout(answer, ctx, { width, height }) {
  const measure = ctx.spec.measures[0];
  const by = ctx.by;
  const names = namesOf(ctx.attr('names'));
  const rows = (answer.rows || []).filter((row) => isNumber(row[measure]));
  const matched = rows.map((row) => ({ row, value: row[by], number: row[measure], shape: shapeOf(row[by], names) }));
  const placed = matched.filter((one) => one.shape);
  const numbers = placed.map((one) => one.number);
  const [min, max] = [Math.min(...numbers), Math.max(...numbers)];
  const share = (number) => (max > min ? (number - min) / (max - min) : 1);
  const fit = ctx.attr('fit') === 'europe' ? [] : placed.map((one) => one.shape);
  const projection = projectionFor(fit, { width, height });
  return { measure, by, placed, missing: matched.filter((one) => !one.shape), min, max, share, path: pathOf(projection), format: ctx.formatOf(measure) };
}

// The values on the countries large enough to hold them
function labels(placed, path, ctx, format) {
  return placed.filter((one) => path.area(one.shape) > 900).map((one) => {
    const [x, y] = path.centroid(one.shape);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${ctx.escape(ctx.format(one.number, format, { compact: true }))}</text>`;
  }).join('');
}

export default ({ attributes }) => ({
  tag: 'my-choropleth-map',
  manifest: {
    kind: 'chart',
    summary: 'A map of Europe: each country coloured by a measure, from a dimension that names countries (France, Germany...). A click on a country filters the page.',
    example: '<my-choropleth-map measure="revenue" by="country"></my-choropleth-map>',
    requires: [['measure'], ['by']],
    attributes: {
      ...attributes.SHAPE_QUERY,
      by: { type: 'dimension', description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
      names: { type: 'text', description: 'Values of by that are not English names of countries: names="Deutschland:Germany, Belgique:Belgium".' },
      fit: { type: 'enum', values: ['values', 'europe'], description: 'The area shown: the countries of the answer (values, the default) or Western Europe.' },
    },
  },
  query: {
    check(attrs) {
      if (String(attrs.by || '').includes(',')) {
        throw Object.assign(new Error('<my-choropleth-map> colours one dimension: by="country".'), { code: 'invalid-value' });
      }
    },
  },
  html: {
    css: CSS,
    render(answer, ctx) {
      const { placed, missing, min, max, share, path, by, format, measure } = layout(answer, ctx, { width: WIDTH, height: HEIGHT });
      const colors = paletteOf(ctx, { image: false });
      const selection = ctx.selectionOf(by);
      const countries = placed.map((one) => {
        const state = ctx.rowState(by, one.value);
        const className = state.checked ? 'selected' : state.excluded && selection.values.length ? 'excluded' : '';
        const text = `${one.value}: ${ctx.format(one.number, format)}`;
        return `<path d="${path(one.shape)}" class="${className}" style="fill: ${colors.ramp(share(one.number))}" data-value="${ctx.escape(JSON.stringify(one.value))}" tabindex="0" role="button" aria-pressed="${state.checked}" aria-label="${ctx.escape(text)}"><title>${ctx.escape(text)}</title></path>`;
      }).join('');
      return `
        <svg class="map" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="group" aria-label="${ctx.escape(`${ctx.label(measure)} by ${ctx.label(by)}`)}">
          ${background(path, { fill: colors.land, stroke: colors.border })}
          ${countries}
          ${labels(placed, path, ctx, format)}
        </svg>
        <div class="legend"><span>${ctx.escape(ctx.format(min, format, { compact: true }))}</span><span class="ramp"></span><span>${ctx.escape(ctx.format(max, format, { compact: true }))}</span><span>${ctx.escape(ctx.label(measure))}</span></div>
        ${missing.length ? `<p class="missing">Not on the map: ${missing.map((one) => ctx.escape(String(one.value))).join(', ')}</p>` : ''}
      `;
    },
  },
  outputs: {
    verdicts: (attrs, { pass, simplified }) => ({
      email: pass, png: pass, xlsx: pass,
      slack: simplified('is drawn as bars of its values in Slack, without the map'),
      teams: simplified('is drawn as bars of its values in Teams, without the map'),
      google_chat: simplified('is drawn as text bars in Google Chat'),
    }),
    // Slack and Teams draw bars of the values, the biggest first
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const rows = [...(answer.rows || [])].filter((row) => isNumber(row[measure])).sort((a, b) => b[measure] - a[measure]);
      return {
        categories: rows.map((row) => ctx.labelText(row[ctx.by])),
        series: [{ name: ctx.label(measure), kind: 'main', values: rows.map((row) => row[measure]), format: ctx.formatOf(measure) }],
      };
    },
    // The email and the PNG: the same map, its legend drawn in the SVG
    svg(answer, ctx, { width, height }) {
      const legendHeight = 36;
      const { placed, min, max, share, path, format, measure } = layout(answer, ctx, { width, height: height - legendHeight });
      const colors = paletteOf(ctx, { image: true });
      const font = 'font-family="Inter, sans-serif"';
      const countries = placed.map((one) => `<path d="${path(one.shape)}" fill="${colors.ramp(share(one.number))}" stroke="#ffffff" stroke-width="1"></path>`).join('');
      const texts = placed.filter((one) => path.area(one.shape) > 900 * (width / WIDTH) ** 2).map((one) => {
        const [x, y] = path.centroid(one.shape);
        return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" ${font} font-size="${Math.round(width / 45)}" font-weight="600" fill="${colors.text}" stroke="#ffffff" stroke-width="4" paint-order="stroke">${ctx.escape(ctx.format(one.number, format, { compact: true }))}</text>`;
      }).join('');
      const stops = [0, 0.5, 1].map((t) => `<stop offset="${t}" stop-color="${colors.ramp(t)}"></stop>`).join('');
      const y = height - legendHeight / 2;
      const size = Math.round(width / 60);
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <defs><linearGradient id="ramp">${stops}</linearGradient></defs>
        <rect width="${width}" height="${height}" fill="#ffffff"></rect>
        ${background(path, { fill: colors.land, stroke: colors.border })}
        ${countries}${texts}
        <text x="20" y="${y}" dominant-baseline="middle" ${font} font-size="${size}" fill="${colors.muted}">${ctx.escape(ctx.format(min, format, { compact: true }))}</text>
        <rect x="${20 + size * 5}" y="${y - 6}" width="${width / 4}" height="12" rx="6" fill="url(#ramp)"></rect>
        <text x="${20 + size * 6 + width / 4}" y="${y}" dominant-baseline="middle" ${font} font-size="${size}" fill="${colors.muted}">${ctx.escape(`${ctx.format(max, format, { compact: true })}  ${ctx.label(measure)}`)}</text>
      </svg>`;
    },
  },
});
