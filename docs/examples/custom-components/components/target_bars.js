// <my-target-bars measure="revenue" by="country" targets="France:120000, *:60000">: each value of by against its
// target, as a progress bar: how far it is, a mark at the target, green once reached. No library: HTML and CSS, an
// element whose render returns HTML. Each row carries data-value: a click filters the page.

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

// The rows with their target and the share of it
function rowsOf({ rows, measure, by, attrs }) {
  const targets = targetsOf(attrs.targets);
  return rows.filter((row) => isNumber(row[measure])).map((row) => {
    const target = targets[String(row[by]).toLowerCase()] ?? targets['*'] ?? null;
    return { value: row[by], number: row[measure], target, ratio: target ? row[measure] / target : null };
  });
}

export default () => ({
  tag: 'my-target-bars',
  type: 'element',
  summary: 'Each value of by against its target: a progress bar, a mark at the target, green once reached, and the share of the target. A click on a row filters the page.',
  example: '<my-target-bars measure="revenue" by="country" targets="France:120000, *:60000"></my-target-bars>',
  attributes: {
    measure: { required: true },
    by: { required: true },
    targets: { required: true, description: 'The target of each value, * for the others: targets="France:120000, Germany:90k, *:60000".' },
  },
  // Each pair is a value, ":" and a number (12k, 1.5m)
  check: [{ if: { targets: 'not matches ^(\\s*(,|$)|[^,]*[^,]:\\s*-?[0-9.]+\\s*[kmKM]?\\s*(,|$))*$' }, code: 'invalid-value', message: '<my-target-bars>: targets is a list of value:target: targets="France:120000, *:60000".' }],
  css: CSS,

  // data: the rows of the answer, the measure, by, the attributes; ctx: format, label, escape, the selection
  render(data, { format, label, escape, stateOf, selection }) {
    const rows = rowsOf(data);
    const scale = Math.max(1, ...rows.map((row) => row.ratio ?? 0)) * 1.05;
    const body = rows.map((row) => {
      const state = stateOf(row.value);
      const classes = ['row', row.ratio >= 1 ? 'reached' : '', state.checked ? 'selected' : '', state.excluded && selection.length ? 'excluded' : ''].filter(Boolean).join(' ');
      const width = row.ratio === null ? 0 : (100 * row.ratio) / scale;
      const text = row.target === null ? format(row.number) : `${format(row.number)} of ${format(row.target)}`;
      return `<div class="${classes}" data-value="${escape(JSON.stringify(row.value))}" tabindex="0" role="button" aria-pressed="${state.checked}" aria-label="${escape(`${row.value}: ${text}`)}">
          <span class="name" title="${escape(String(row.value))}">${escape(String(row.value))}</span>
          <span class="track" title="${escape(text)}"><span class="fill" style="width: ${width.toFixed(1)}%"></span>${row.target === null ? '' : `<span class="goal" style="left: ${(100 / scale).toFixed(1)}%"></span>`}</span>
          <span class="figure"><b>${row.ratio === null ? '—' : escape(format(row.ratio, 'pct'))}</b> <small>${escape(text)}</small></span>
        </div>`;
    }).join('');
    const reached = rows.filter((row) => row.ratio >= 1).length;
    return `<div class="rows">${body}</div><p class="note">${reached} of ${rows.length} at target · ${escape(label(data.measure))}</p>`;
  },

  outputs: {
    verdicts: {
      email: { simplified: 'is drawn as bars of the share of each target in an email' },
      png: { simplified: 'is drawn as bars of the share of each target' },
      xlsx: 'pass',
      slack: { simplified: 'is drawn as bars of the share of each target in Slack' },
      teams: { simplified: 'is drawn as bars of the share of each target in Teams' },
      google_chat: { simplified: 'is drawn as text bars in Google Chat' },
    },
    // The share of the target of each value, as bars the channels draw themselves
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const rows = rowsOf({ rows: answer.rows || [], measure, by: ctx.by, attrs: { targets: ctx.attr('targets') } }).filter((row) => row.ratio !== null);
      return {
        categories: rows.map((row) => ctx.labelText(row.value)),
        series: [{ name: `${ctx.label(measure)}, share of target`, kind: 'main', values: rows.map((row) => Math.round(row.ratio * 1000) / 1000), format: 'pct' }],
      };
    },
  },
});
