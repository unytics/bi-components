// <my-target-bars measure="revenue" by="country" targets="France:120000, *:60000">: each value of by against its
// target, as a progress bar: how far it is, a mark at the target, green once reached. No library: HTML and CSS, the
// level html of BIComponents.define. Each row carries data-value: a click filters the page.

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const CSS = `
  .rows { display: grid; grid-template-columns: minmax(5rem, auto) 1fr auto; gap: .45rem .75rem; align-items: center; font-size: .875rem; }
  .row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; cursor: pointer; }
  .row > * { transition: opacity .15s; }
  .row.excluded > * { opacity: .35; }
  .row.selected .name { font-weight: 700; }
  .row:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 2px; }
  .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .track { position: relative; height: 1.1rem; border-radius: .3rem; background: color-mix(in srgb, currentColor 8%, transparent); }
  .fill { position: absolute; inset: 0 auto 0 0; border-radius: .3rem; background: var(--bic-primary, #0e7490); }
  .reached .fill { background: var(--bic-success, #15803d); }
  .goal { position: absolute; top: -.2rem; bottom: -.2rem; width: 2px; background: currentColor; }
  .figure { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .figure b { display: inline-block; min-width: 3.2rem; }
  .figure small { color: var(--bic-muted, inherit); }
  .reached .figure b { color: var(--bic-success, #15803d); }
  .note { margin: .5rem 0 0; font-size: .8125rem; color: var(--bic-muted, inherit); }
`;

// targets="France:120000, Germany:90k, *:60000" -> { france: 120000, ..., '*': 60000 }
const NUMBER = /^(-?[\d.]+)\s*([km])?$/i;
function targetsOf(written) {
  const targets = {};
  for (const pair of String(written || '').split(',')) {
    const at = pair.lastIndexOf(':');
    const [name, text] = [pair.slice(0, at).trim().toLowerCase(), pair.slice(at + 1).trim()];
    const match = NUMBER.exec(text);
    if (at > 0 && match) {
      targets[name] = Number(match[1]) * ({ k: 1e3, m: 1e6 }[(match[2] || '').toLowerCase()] || 1);
    }
  }
  return targets;
}

function rowsOf(answer, ctx) {
  const measure = ctx.spec.measures[0];
  const targets = targetsOf(ctx.attr('targets'));
  return (answer.rows || []).filter((row) => isNumber(row[measure])).map((row) => {
    const target = targets[String(row[ctx.by]).toLowerCase()] ?? targets['*'] ?? null;
    return { value: row[ctx.by], number: row[measure], target, ratio: target ? row[measure] / target : null };
  });
}

export default ({ attributes }) => ({
  tag: 'my-target-bars',
  manifest: {
    kind: 'table',
    summary: 'Each value of by against its target: a progress bar, a mark at the target, green once reached, and the share of the target. A click on a row filters the page.',
    example: '<my-target-bars measure="revenue" by="country" targets="France:120000, *:60000"></my-target-bars>',
    requires: [['measure'], ['by'], ['targets']],
    attributes: {
      ...attributes.SHAPE_QUERY,
      targets: { type: 'text', description: 'The target of each value, * for the others: targets="France:120000, Germany:90k, *:60000".' },
    },
  },
  query: {
    check(attrs) {
      const pairs = String(attrs.targets || '').split(',').filter((pair) => pair.trim());
      const wrong = pairs.find((pair) => !NUMBER.test(pair.slice(pair.lastIndexOf(':') + 1).trim()) || pair.lastIndexOf(':') < 1);
      if (wrong) {
        throw Object.assign(new Error(`<my-target-bars>: "${wrong.trim()}" is not a target: targets="France:120000, *:60000".`), { code: 'invalid-value' });
      }
    },
  },
  html: {
    css: CSS,
    render(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const format = ctx.formatOf(measure);
      const rows = rowsOf(answer, ctx);
      const scale = Math.max(1, ...rows.map((row) => row.ratio ?? 0)) * 1.05;
      const selection = ctx.selectionOf(ctx.by);
      const body = rows.map((row) => {
        const state = ctx.rowState(ctx.by, row.value);
        const classes = ['row', row.ratio >= 1 ? 'reached' : '', state.checked ? 'selected' : '', state.excluded && selection.values.length ? 'excluded' : ''].filter(Boolean).join(' ');
        const width = row.ratio === null ? 0 : (100 * row.ratio) / scale;
        const text = row.target === null ? ctx.format(row.number, format) : `${ctx.format(row.number, format)} of ${ctx.format(row.target, format)}`;
        return `<div class="${classes}" data-value="${ctx.escape(JSON.stringify(row.value))}" tabindex="0" role="button" aria-pressed="${state.checked}" aria-label="${ctx.escape(`${row.value}: ${text}`)}">
            <span class="name" title="${ctx.escape(String(row.value))}">${ctx.escape(String(row.value))}</span>
            <span class="track" title="${ctx.escape(text)}"><span class="fill" style="width: ${width.toFixed(1)}%"></span>${row.target === null ? '' : `<span class="goal" style="left: ${(100 / scale).toFixed(1)}%"></span>`}</span>
            <span class="figure"><b>${row.ratio === null ? '—' : ctx.escape(ctx.format(row.ratio, 'pct'))}</b> <small>${ctx.escape(text)}</small></span>
          </div>`;
      }).join('');
      const reached = rows.filter((row) => row.ratio >= 1).length;
      return `<div class="rows">${body}</div><p class="note">${reached} of ${rows.length} at target · ${ctx.escape(ctx.label(measure))}</p>`;
    },
  },
  outputs: {
    verdicts: (attrs, { pass, simplified }) => ({
      email: simplified('is drawn as bars of the share of each target in an email'),
      png: simplified('is drawn as bars of the share of each target'),
      xlsx: pass,
      slack: simplified('is drawn as bars of the share of each target in Slack'),
      teams: simplified('is drawn as bars of the share of each target in Teams'),
      google_chat: simplified('is drawn as text bars in Google Chat'),
    }),
    // The share of the target of each value, as bars the channels draw themselves
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const rows = rowsOf(answer, ctx).filter((row) => row.ratio !== null);
      return {
        categories: rows.map((row) => ctx.labelText(row.value)),
        series: [{ name: `${ctx.label(ctx.spec.measures[0])}, share of target`, kind: 'main', values: rows.map((row) => Math.round(row.ratio * 1000) / 1000), format: 'pct' }],
      };
    },
  },
});
