// <score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget">
//
// A definition (src/registry.js) at the level of a key figure: the library asks the value, the period compared and
// the trend, formats them, and gives `figure`; the card writes it. Pure module.
//
// figure: { measure, title, value (text), raw, format, rule (good, bad, warn or null: the class bic-<rule>),
//           change: null | { value, text, tone (good, bad, neutral), label, spoken, note },
//           trend: null | { lines (the points of each <polyline>), previous (those of the period compared, dashed), width, height, title } }
import { GRANULARITIES, MEASURE_REQUIRED, VALUE_QUERY, compareLabel, good, title, valueCompare, valueFormat, variation } from '../attributes.js';

// Left-aligned, as a column of figures: the label, the figure (tabular, never cut), its change and its trend
const CSS = `
  /* (a container: the figure gets smaller in a narrow card, rather than cut. Never wider than its cell:
     three cards side by side on a phone stay in their columns rather than run into each other) */
  :host { display: block; container-type: inline-size; min-width: min(8em, 100%); }
  .container { text-align: left; }
  p { margin: 0; }
  .title { font-size: .8125em; font-weight: 500; line-height: 1.35; color: var(--bic-muted, inherit); }
  .value { font-size: 2em; font-weight: 600; line-height: 1.15; letter-spacing: -.01em; margin-top: .15rem; white-space: pre-line; }
  .value code { font: inherit; font-variant-numeric: tabular-nums; white-space: nowrap; }
  @container (width < 14em) { .value { font-size: 1.5em; } }
  /* Narrower: the figure follows the width of the card (about 6em for "€1,121,103"), and wraps as a last resort */
  @container (width < 10em) { .value { font-size: clamp(.9em, 15cqi, 1.25em); } .value code { white-space: normal; overflow-wrap: anywhere; } }
  .delta-row { margin-top: .3rem; font-size: .8125em; line-height: 1.35; }
  .delta { display: inline-block; padding: 0 .35em; border-radius: calc(var(--bic-radius, .25rem) * .75); font-weight: 600; white-space: nowrap; }
  .delta.good { color: var(--bic-success, #0b7a3e); background: color-mix(in srgb, var(--bic-success, #0b7a3e) 12%, transparent); }
  .delta.bad { color: var(--bic-error, #c62a1f); background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); }
  .delta.neutral { background: color-mix(in srgb, currentColor 8%, transparent); }
  .delta-label, .target-text { color: var(--bic-muted, inherit); }
  .sparkline { display: block; margin: .5rem 0 0; width: 100%; max-width: 100%; height: 28px; overflow: visible; }
  .sparkline polyline { fill: none; stroke: var(--bic-primary, #0e7490); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .sparkline polyline.previous { stroke: var(--bic-muted, #888); stroke-width: 1; stroke-dasharray: 3 2; }
  .target { margin: .6rem 0 0; }
  .target-bar { height: 4px; border-radius: 2px; overflow: hidden; background: color-mix(in srgb, currentColor 10%, transparent); }
  .target-fill { height: 100%; border-radius: 2px; background: var(--bic-primary, #0e7490); }
  .target.reached .target-fill { background: var(--bic-success, #0b7a3e); }
  .target-text { margin-top: .3rem; font-size: .8125em; }
  /* sets="measure": a card to choose, tinted when chosen */
  :host([sets]) { cursor: pointer; border-radius: var(--bic-radius, .25rem); }
  :host([sets]:hover) { outline: 1px solid var(--bic-border, color-mix(in srgb, currentColor 15%, transparent)); }
  :host([sets]:focus-visible) { outline: 2px solid var(--bic-primary, #0e7490); }
  :host([data-selected]) { background: color-mix(in srgb, var(--bic-primary, #0e7490) 13%, transparent); }
  :host([data-selected]) .title { color: var(--bic-primary, #0e7490); font-weight: 600; }
`;

// The change against the period compared: a coloured badge, read as a whole by a screen reader ("+4.2% compared
// with the previous period"); what the engine says of the comparison only on hover
function badge(change, escape) {
  if (!change) {
    return '';
  }
  const noted = change.note ? escape(change.note) : '';
  return `<p class="delta-row"${noted ? ` title="${noted}"` : ''}><span class="delta ${change.value < 0 ? 'down' : 'up'} ${change.tone}" role="img" aria-label="${escape(change.spoken)}"${noted ? ` aria-description="${noted}"` : ''}>${escape(change.text)}</span>${change.label ? ` <span class="delta-label" aria-hidden="true">${escape(change.label)}</span>` : ''}</p>`;
}

// An inline SVG: a card stays light, without ECharts
function sparkline(trend, escape) {
  if (!trend) {
    return '';
  }
  const label = escape(trend.title);
  return `
      <svg class="sparkline" part="sparkline" viewBox="0 0 ${trend.width} ${trend.height}" preserveAspectRatio="none" width="${trend.width}" height="${trend.height}" role="img" aria-label="${label}">
        <title>${label}</title>
        ${(trend.previous || []).map((points) => `<polyline class="previous" points="${points}"></polyline>`).join('')}
        ${trend.lines.map((points) => `<polyline points="${points}"></polyline>`).join('')}
      </svg>
    `;
}

// target="1200000": a thin progress bar and "82% of target". target="1200000:Budget": "82% of Budget".
// The bar is full and green from 100 %. A number as a whole: "1,200,000" or "1.2M" draws nothing.
function target(value, ctx) {
  const written = ctx.attr('target') || '';
  const colon = written.indexOf(':');
  const raw = (colon === -1 ? written : written.slice(0, colon)).trim();
  const label = colon === -1 ? '' : written.slice(colon + 1).trim();
  const goal = raw ? Number(raw) : NaN;
  if (!Number.isFinite(goal) || goal <= 0 || typeof value !== 'number' || !Number.isFinite(value)) {
    return '';
  }
  const percent = Math.round((value / goal) * 100);
  const filled = Math.max(0, Math.min(100, percent));
  const share = ctx.format(percent / 100, 'pct');
  const text = label ? ctx.msg('scorecard.target_named', { share, label }) : ctx.msg('scorecard.target', { share });
  return `
      <div class="target${value >= goal ? ' reached' : ''}">
        <div class="target-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${filled}" aria-label="${ctx.escape(text)}">
          <div class="target-fill" style="width: ${value >= goal ? 100 : Math.min(filled, 99)}%"></div>
        </div>
        <p class="target-text">${ctx.escape(text)}</p>
      </div>
    `;
}

const has = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== 'false';

export default {
  tag: 'score-card',
  manifest: {
    kind: 'value',
    summary: 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.',
    example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
    requires: MEASURE_REQUIRED,
    attributes: {
      ...VALUE_QUERY,
      title,
      format: valueFormat,
      compare: valueCompare,
      'compare-label': compareLabel,
      variation,
      good,
      sparkline: { type: 'enum', values: GRANULARITIES, description: 'A small line under the value, per grain as time (without a value: the date_granularity option, else month).' },
      target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
      compact: { type: 'boolean', description: 'A big value shortened, €190.5K for €190,466 (from 10,000), with a named format.' },
      'sparkline-compare': { type: 'boolean', description: 'With sparkline, compare and named measures: the period compared too, dashed behind the line.' },
      delta: { type: 'boolean', description: 'With compare: the change in the unit of the measure before its ratio, +€5,951 +3.2%.' },
      sets: { type: 'text', description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
      selected: { type: 'boolean', description: 'With sets: the card is the one chosen, whatever the view says (a template writes it on its default).' },
    },
  },

  figure: {
    css: CSS,
    html(figure, ctx) {
      const { escape } = ctx;
      return `
      <div class="container" part="card" role="group" aria-labelledby="bic-card-title">
        <p class="title" part="label" id="bic-card-title">${escape(figure.title)}</p>
        <p class="value" part="value"><code${figure.rule ? ` class="bic-${figure.rule}"` : ''}>${escape(figure.value)}</code></p>
        ${badge(figure.change, escape)}
        ${sparkline(figure.trend, escape)}
        ${target(figure.raw, ctx)}
      </div>
    `;
    },
  },

  outputs: {
    verdicts: (attrs, { pass, simplified, refused }) => ({
      email: simplified(has(attrs, 'sparkline') ? 'loses its sparkline in the email' : null),
      teams: simplified(has(attrs, 'sparkline') ? 'loses its sparkline in Teams' : null),
      slack: simplified(has(attrs, 'sparkline') ? 'loses its sparkline in Slack' : null),
      google_chat: simplified(has(attrs, 'sparkline') ? 'loses its sparkline in Google Chat' : null),
      xlsx: pass,
      png: refused('is not a chart: <output-png> draws charts only'),
    }),
  },
};
