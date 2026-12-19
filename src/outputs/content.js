// What an output shows, whatever its channel: the selection of the output, its components read from their answers,
// as a list of blocks. Each translator (teams.js, slack.js, google_chat.js, email.js, xlsx_output.js, png.js) writes these
// blocks in its own channel. Pure module, browser and Node.
//
// A block: heading { level, text } · paragraph { parts } · list { ordered, start, items, sub } · quote { blocks } ·
// kpis { items } · chart · table · tabs { sections: [{ title, blocks }] } · row { blocks } · unavailable { title, message }
// · divider. A list of a <bi-markdown> may have a second level: sub[i] is the list inside its item i, or null.
// A part of a text: { text, strong, em, code, href, mailto, tone } (tone: good, bad or neutral, of a change)
import { namedIn, splitList } from '../query_spec.js';
import { columnLabel, formatValue, formatVariation, isDateColumn, parseFormat, parseFormats, readVariation, ruleOf, splitRules, variationBetween } from '../format.js';
import { binWidth, checkAnswer, formatOf as columnFormat, labelKey as labelKeyOf, previousColumn, variationColumn, variationFormat } from '../answer.js';
import { answerLabels } from '../export.js';
import { readMarkdown, isSafeMarkdownLink } from '../markdown.js';
import { sourceOfNode } from '../markdown_check.js';
import { describeChart } from '../describe.js';
import { buildSeries } from '../components/series.js';
import { histogramBars, waterfallSteps, scatterPoints, measureName } from '../components/chart_shapes.js';
import { definitionOf, levelOf } from '../registry.js';
import { attrOf } from '../definition_context.js';
import { isSafeLink, linkOf } from '../components/table_helpers.js';
import { msg } from '../i18n.js';
import { elements, textOf, clean } from './tree.js';
import { selection, allowedIn } from './select.js';
import { isChart, isFigure, FILTER_TAGS, DEFAULT_ROWS, CHANNEL_ROWS, isContent, verdictOf, componentName } from './kinds.js';
import { componentQueries } from './plan.js';
import { queryKey } from './key.js';
import { dayText, dateTimeText, selectionLine } from './text.js';

// A definition of kind table or explore that asks its own query (not a composition, not one without a query)
const drawsAnswer = (tag) => {
  const definition = definitionOf(tag);
  return Boolean(definition) && ['table', 'explore'].includes(definition.manifest.kind) && levelOf(definition) !== 'compose' && !definition.query?.none;
};


const CONTAINERS = new Set(['div', 'section', 'article', 'header', 'footer', 'aside', 'main', 'figure', 'details', 'nav', 'bi-dashboard', 'body', 'html', 'form', 'fieldset', 'center']);
const TEXT_BLOCKS = new Set(['p', 'blockquote', 'figcaption', 'summary', 'address', 'pre', 'dd', 'dt', 'caption']);
const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const ISO_DAY = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.000)?Z?)?$/;
const present = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== 'false';

// A label of a chart or a cell: a day without its midnight
export function labelText(value, lang) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  const day = ISO_DAY.exec(String(value));
  if (day) {
    return dayText(day[1], lang, { year: true, month: 'short' });
  }
  return typeof value === 'number' ? String(value) : String(value);
}

// The value of a cell in a text: a number in its format, a day without its midnight. The format of the column of a
// variation is { variation: "ratio" | "absolute", of: the format of its measure }: "+6.7%", "+2.0 pts".
export function cellText(value, format, locale) {
  if (format && typeof format === 'object' && format.variation) {
    return formatVariation({ value, format: format.variation }, format.of, { locale });
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return formatValue(value, format, { locale });
  }
  const day = ISO_DAY.exec(String(value ?? ''));
  return day ? day[1] : formatValue(value, undefined, { locale });
}

// "▲ +4.2%", "▲ +2.0 pts": a variation ({ value, format } of readVariation) is never a colour alone. measureFormat:
// the format of its measure, which an absolute variation is written in.
export function deltaText(variation, measureFormat, locale) {
  const value = variation?.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '';
  }
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : '■';
  return `${arrow} ${formatVariation(variation, measureFormat, { locale })}`;
}

// The format of a measure: its own (format="revenue:eur"), else the one of the component, else the one of its column
function formatOf(attrs, answer, name) {
  const { shared } = parseFormat(attrs.format);
  return namedIn(parseFormats(attrs.format), name) ?? (shared || columnFormat(answer, name) || (present(attrs, 'normalized') ? 'pct' : undefined));
}

const labelOf = (answer, name) => columnLabel(answer, name);

// The parts of an inline text: strong, em, code, links (safe ones only), the values of <bi-value>
function partsOf(node, ctx, style = {}) {
  const parts = [];
  for (const child of node.children || []) {
    if (child.tag === '#text') {
      parts.push({ text: child.text, ...style });
    }
    else if (!allowedIn(child, ctx.output) || !isContent(child) || FILTER_TAGS.includes(child.tag)) {
      continue;
    }
    else if (child.tag === 'br') {
      parts.push({ text: '\n', ...style });
    }
    else if (child.tag === 'bi-value') {
      parts.push(...ctx.valueParts(child, style));
    }
    else if (['strong', 'b'].includes(child.tag)) {
      parts.push(...partsOf(child, ctx, { ...style, strong: true }));
    }
    else if (['em', 'i'].includes(child.tag)) {
      parts.push(...partsOf(child, ctx, { ...style, em: true }));
    }
    else if (['code', 'kbd', 'samp'].includes(child.tag)) {
      parts.push({ text: textOf(child), ...style, code: true });
    }
    else if (child.tag === 'a') {
      const href = (child.attrs.href || '').trim();
      const safe = /^https?:\/\//i.test(href) && isSafeLink(href) && ctx.linkAllowed(href);
      parts.push(...partsOf(child, ctx, safe ? { ...style, href } : style));
    }
    else {
      parts.push(...partsOf(child, ctx, style));
    }
  }
  // Spaces collapsed, as a browser draws them
  const merged = [];
  for (const part of parts) {
    const text = part.text === '\n' ? '\n' : part.text.replace(/\s+/g, ' ');
    if (text) {
      merged.push({ ...part, text });
    }
  }
  if (merged.length) {
    merged[0] = { ...merged[0], text: merged[0].text.replace(/^ +/, '') };
    const last = merged.length - 1;
    merged[last] = { ...merged[last], text: merged[last].text.replace(/ +$/, '') };
  }
  return merged.filter((part) => part.text);
}

// A number for a card: the float noise of a sum taken off (2090.6400000000003 -> 2090.64)
export const tidy = (value) => (typeof value === 'number' && Number.isFinite(value) ? Number(value.toPrecision(12)) : value);

export const partsText = (parts) => parts.map((part) => part.text).join('');

// Next parts of the same style as one: a channel whose markup pairs its marks (**, *) would read **a****b** wrong.
// The tone of a part is left out: a channel that merges does not color.
export function mergeParts(parts) {
  const same = (a, b) => ['strong', 'em', 'code', 'href', 'mailto'].every((key) => (a[key] ?? null) === (b[key] ?? null));
  const out = [];
  for (const { tone, ...part } of parts) {
    const last = out[out.length - 1];
    if (last && part.text !== '\n' && last.text !== '\n' && same(last, part)) {
      last.text += part.text;
    }
    else {
      out.push({ ...part });
    }
  }
  return out;
}

// The content of an output: { title, lang, locale, selectionText, dataAt, link, blocks, verdicts, problems }
// ctx: { output, kind, answers: { key: { columns, rows, meta } }, errors: { key: { message } }, state, selection, lang, locale,
//        timezone, computedAt, link, linkHosts, ref(node), maxRows }
export function buildContent(root, output, options) {
  const kind = output.kind;
  const lang = (output.attrs.lang || options.lang || 'en').trim() || 'en';
  const locale = options.locale || lang;
  const timezone = (output.attrs.timezone || options.timezone || 'UTC').trim();
  const problems = [];
  const verdicts = [];
  const asked = Number.parseInt(output.attrs['max-rows'], 10);
  const maxRows = kind === 'xlsx' ? Infinity : Math.min(asked > 0 ? asked : DEFAULT_ROWS[kind] ?? 25, CHANNEL_ROWS[kind] ?? 500);
  const linkHosts = options.linkHosts || null;
  const ctx = {
    output,
    linkAllowed: (href) => !linkHosts || linkHosts.some((host) => new URL(href).host === host),
  };

  // An answer of the file, checked against its query (src/answer.js): one without `columns`, or with the `meta` keys of
  // contract 1, is an error of that query, with what to write instead
  const given = (key, spec, attrs) => {
    try {
      checkAnswer(spec, options.answers[key]);
    }
    catch (error) {
      return { error: error.message, key, spec };
    }
    return { ...options.answers[key], key, spec, ...(attrs ? { attrs } : {}) };
  };

  // The answer of a query of a component: { columns, rows, meta }, { error }, or null when the answers have none
  const answerOf = (node, role = 'main') => {
    const query = componentQueries(node, options.state).find((one) => one.role === role);
    if (!query) {
      return null;
    }
    const key = queryKey(query.spec);
    if (options.errors?.[key]) {
      return { error: options.errors[key].message || 'refused', key, spec: query.spec };
    }
    if (options.answers?.[key]) {
      return given(key, query.spec, query.attrs);
    }
    return { missing: true, key, spec: query.spec };
  };
  const failed = (node, answer) => {
    if (answer?.missing) {
      problems.push({ level: 'error', code: 'output-answers', node, message: `${componentName(node)} has no answer (key ${answer.key}): run the plan of this document again, with the same today and timezone, and answer each of its queries.` });
      return { type: 'unavailable', ref: options.ref(node), title: node.attrs.title || null, message: msg('output.unavailable', { reason: 'no answer' }, lang) };
    }
    if (answer?.error) {
      problems.push({ level: options.allowErrors ? 'warning' : 'error', code: 'output-answers', node, message: `${componentName(node)}: the engine did not answer (${answer.error}).` });
      return { type: 'unavailable', ref: options.ref(node), title: node.attrs.title || null, message: msg('output.unavailable', { reason: answer.error }, lang) };
    }
    return null;
  };

  // The <bi-value>s written in the text, in order: the XLSX lists them with the key figures
  const values = [];

  // The value of a key figure or of a <bi-value>: its row, format, rule, and change against the period compared
  // (variation: { value, format } of readVariation; delta: its value). variation="absolute" on the tag wins over the
  // column of the measure. A column of variation in the answer is shown as it is, never recomputed.
  const figure = (node, answer) => {
    const measure = answer.spec.measures[0];
    const row = answer.rows?.[0];
    const { format, rules } = splitRules(node.attrs.format);
    const used = format || columnFormat(answer, measure) || undefined;
    const compared = present(node.attrs, 'compare');
    const attr = node.attrs.variation;
    let variation = compared ? readVariation(row, answer, measure, { attr }) : { value: null, format: 'ratio' };
    const column = compared ? previousColumn(answer, measure) : null;
    let previous = column ? row?.[column] ?? null : null;
    if (compared && answer.spec.mode === 'table') {
      // Table mode: the same query on the period compared with, a second answer
      const before = answerOf(node, 'previous')?.rows?.[0]?.[measure];
      previous = typeof before === 'number' ? before : null;
      variation = { value: variationBetween(row?.[measure], before, variation.format), format: variation.format };
    }
    const delta = variation.value;
    const good = node.attrs.good || 'up';
    const tone = delta === null ? null : good === 'none' || delta === 0 ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
    return { measure, row, raw: row?.[measure] ?? null, used, rule: ruleOf(row?.[measure], rules), delta, variation, previous, tone };
  };

  // The parts of a <bi-value>, as it shows in the page (show: value, change, both, previous); "—" when it has no
  // value or its query failed (the problem of the output says why)
  ctx.valueParts = (node, style = {}) => {
    const answer = answerOf(node);
    if (!answer || answer.missing || answer.error) {
      failed(node, answer);
      return [{ text: '—', ...style }];
    }
    const { raw, used, rule, delta, variation, previous, tone } = figure(node, answer);
    if (!values.some((item) => item.node === node)) {
      values.push({ node, item: null });
    }
    const written = (node.attrs.show || '').trim();
    const show = ['value', 'change', 'both', 'previous'].includes(written) ? written : present(node.attrs, 'compare') ? 'both' : 'value';
    const label = (node.attrs['compare-label'] || '').trim();
    const change = () => [{ text: formatVariation(variation, used, { locale }), ...style, tone }, ...(label ? [{ text: ` ${label}`, ...style }] : [])];
    if (show === 'previous') {
      return [{ text: previous === null ? '—' : formatValue(previous, used, { locale }), ...style }];
    }
    if (show === 'change') {
      return delta === null ? [{ text: '—', ...style }] : change();
    }
    const value = { text: raw === null ? '—' : formatValue(raw, used, { locale }), ...style, ...(rule ? { tone: rule } : {}) };
    return show === 'both' && delta !== null && raw !== null ? [value, { text: ' (', ...style }, ...change(), { text: ')', ...style }] : [value];
  };

  const kpi = (node) => {
    const answer = answerOf(node);
    const unavailable = failed(node, answer);
    const measure = answer?.spec?.measures?.[0];
    const title = node.attrs.title || (measure ? labelOf(answer, measure) : '');
    if (unavailable) {
      return { ref: options.ref(node), title, value: '—', raw: null, delta: null, deltaText: '', tone: null, compareLabel: '', unavailable: unavailable.message };
    }
    const { row, used, delta, variation, tone: toneOf } = figure(node, answer);
    // (the badge of a card counts no change as good, unless good="none")
    const tone = delta === 0 && node.attrs.good !== 'none' ? 'good' : toneOf;
    return {
      ref: options.ref(node),
      title,
      value: formatValue(row?.[measure], used, { locale }),
      raw: row?.[measure] ?? null,
      format: used,
      delta,
      // (ratio or absolute: how the Excel file writes the change)
      variation: variation.format,
      deltaText: deltaText(variation, used, locale),
      tone,
      compareLabel: delta === null ? '' : (node.attrs['compare-label'] || '').trim(),
    };
  };

  const chart = (node, attrsOverride = null, answerOverride = null) => {
    const attrs = attrsOverride || node.attrs;
    const answer = answerOverride || answerOf(node);
    const unavailable = failed(node, answer);
    if (unavailable) {
      return unavailable;
    }
    const rows = answer.rows || [];
    const meta = answer.meta || {};
    const spec = answer.spec;
    const labels = answerLabels(answer);
    const tag = attrsOverride ? 'bar-chart' : node.tag;
    const definition = definitionOf(tag);
    const block = {
      type: 'chart', ref: options.ref(node), tag, id: node.attrs.id || null, title: attrs.title || null,
      horizontal: present(attrs, 'horizontal'), stacked: present(attrs, 'stacked') ? (attrs.stacked === 'percent' ? 'percent' : 'value') : null,
      categories: [], series: [], columns: answer.columns || [], rows, meta, spec, attrs,
    };
    const drawn = ['bar-chart', 'line-chart', 'area-chart'].includes(tag) ? splitList(attrs.measure).length || 1 : 1;
    const measures = spec.measures.slice(0, Math.max(1, drawn));
    const by = splitList(attrs.by)[0] || null;
    let dimensions = spec.dimensions?.length ? [...spec.dimensions] : [];
    let time = false;
    if (['bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart'].includes(tag)) {
      const breakdown = (attrs['breakdown-by'] || attrs['repeat-by'] || '').trim() || null;
      const labelKey = labelKeyOf(spec, by);
      const built = buildSeries(rows, {
        measures: ['pie-chart', 'doughnut-chart'].includes(tag) ? measures.slice(0, 1) : measures,
        breakdown: ['pie-chart', 'doughnut-chart'].includes(tag) ? null : breakdown,
        labelKey,
        labels,
        comparison: { column: previousColumn(answer, measures[0]), name: msg('chart.comparison', {}, lang) },
        stacked: Boolean(block.stacked),
      });
      time = !by && Boolean(labelKey);
      block.categories = built.labels.map((label) => labelText(label, lang));
      // The days of a time series, as ISO dates: a channel that draws a time axis takes them (Teams)
      block.days = built.labels.length && built.labels.every((label) => ISO_DAY.test(String(label))) ? built.labels.map((label) => ISO_DAY.exec(String(label))[1]) : null;
      block.series = built.series.map((item) => ({ name: item.name, kind: item.kind, values: item.values.map((value) => (typeof value === 'number' ? value : value === null || value === undefined ? null : Number(value))), format: formatOf(attrs, answer, item.measure) }));
      if (!dimensions.length && labelKey) {
        dimensions = [labelKey];
      }
    }
    else if (tag === 'histogram-chart') {
      const width = Number(attrs['bin-width']) || binWidth(answer, by) || 1;
      const bars = histogramBars(rows, { by, measure: measures[0], width });
      block.categories = bars.map((bar) => `${formatValue(bar.start, undefined, { locale })}–${formatValue(bar.end, undefined, { locale })}`);
      block.series = [{ name: labelOf(answer, measures[0]), kind: 'main', values: bars.map((bar) => bar.value), format: formatOf(attrs, answer, measures[0]) }];
    }
    else if (tag === 'waterfall-chart') {
      const values = by ? rows.map((row) => row[spec.measures[0]]) : spec.measures.map((measure) => rows[0]?.[measure]);
      const names = by ? rows.map((row) => labelText(row[by], lang)) : spec.measures.map((measure) => measureName(measure, labels));
      const total = present(attrs, 'total');
      const steps = waterfallSteps(values, { start: !by, total });
      block.categories = [...names, ...(total ? [attrs.total?.trim() || msg('output.total', {}, lang)] : [])];
      block.steps = steps;
      block.series = [{ name: labelOf(answer, spec.measures[0]), kind: 'main', values: steps.map((step) => step.value), format: formatOf(attrs, answer, spec.measures[0]) }];
    }
    else if (tag === 'scatter-chart') {
      const [x, y, size] = spec.measures;
      const color = (attrs.color || '').trim() || null;
      const { groups } = scatterPoints(rows, { by, x, y, size: size || null, color });
      block.points = groups.flatMap((group) => group.points);
      block.axes = { x: { name: labelOf(answer, x), format: formatOf(attrs, answer, x) }, y: { name: labelOf(answer, y), format: formatOf(attrs, answer, y) } };
      block.series = [];
    }
    else if (definition) {
      // A definition (src/registry.js): its block, in the shape it names; without, a table of its answer in a message
      // and an image of its option (or its svg) in a file. A definition with no image at all (levels html and
      // element without outputs.svg) is a table of its answer everywhere.
      const own = definition.outputs?.block?.(answer, outputContext(answer, attrs, by));
      const drawn = typeof definition.option === 'function' || typeof definition.outputs?.svg === 'function';
      if (!own && (['teams', 'slack', 'google_chat'].includes(kind) || !drawn)) {
        return answerTable(node, answer);
      }
      Object.assign(block, own || {}, { shape: definition.outputs?.shape || null });
    }
    // The name of what the categories are (Country, Month): the head of their column where a chart becomes a table.
    // The periods of a time series without a label read as their grain; in a sentence, in lower case.
    const head = (name, lower = false) => columnLabel(answer, name, { spec, lang, lower });
    block.categoryLabel = by ? head(by) : dimensions[0] ? head(dimensions[0]) : null;
    const described = ['bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart'].includes(tag) ? measures : spec.measures;
    const first = dimensions[0];
    time = time || (Boolean(first) && isDateColumn(rows.map((row) => row[first])));
    block.alt = describeChart({
      tag,
      title: attrs.title || null,
      measures: described.map((name) => ({ key: name, label: labelOf(answer, name), format: formatOf(attrs, answer, name) })),
      dimensions,
      dimensionLabel: dimensions.map((name) => head(name, true)).join(', '),
      rows,
      time,
      lang,
      locale,
    });
    block.format = block.format || block.series[0]?.format;
    return block;
  };

  // What a definition is given to write its block: as the `ctx` of its option, for a file or a message
  const outputContext = (answer, attrs, by) => ({
    spec: answer.spec,
    by,
    attr: attrOf(attrs),
    label: (name) => columnLabel(answer, name, { spec: answer.spec, lang }),
    labelText: (value) => labelText(value, lang),
    formatOf: (name) => formatOf(attrs, answer, name),
    format: (value, format, more) => formatValue(value, format, { locale, ...more }),
    msg: (key, params) => msg(key, params, lang),
    lang,
    locale,
  });

  // The answer of a component as a table: every column of its answer, in its order
  const answerTable = (node, answer) => {
    const rows = answer.rows || [];
    const shown = rows.slice(0, maxRows);
    const columns = (answer.columns || []).map((column) => ({
      key: column.name, label: labelOf(answer, column.name), format: formatOf(node.attrs, answer, column.name), numeric: rows.some((row) => typeof row[column.name] === 'number'),
    }));
    return {
      type: 'table', ref: options.ref(node), id: node.attrs.id || null, title: node.attrs.title || null, columns, rows: shown, totalRows: rows.length, total: null,
      note: shown.length < rows.length ? msg('output.rows_shown', { shown: shown.length, total: rows.length }, lang) : null,
    };
  };

  const table = (node) => {
    const answer = answerOf(node);
    const unavailable = failed(node, answer);
    if (unavailable) {
      return unavailable;
    }
    const attrs = node.attrs;
    const rows = answer.rows || [];
    const spec = answer.spec;
    const breakdown = (attrs['breakdown-by'] || '').trim();
    const keys = [...splitList(attrs.by), ...splitList(attrs.attributes), ...(breakdown ? [breakdown] : []), ...spec.measures];
    const present_ = (key) => !rows.length || rows.some((row) => Object.hasOwn(row, key));
    const columns = keys.filter((key, index) => keys.indexOf(key) === index && present_(key)).map((key) => ({
      key, label: labelOf(answer, key), format: spec.measures.includes(key) ? formatOf(attrs, answer, key) : undefined, numeric: spec.measures.includes(key),
    }));
    // A comparison the engine answered: its change, as a column after its measure. A column of variation is shown
    // as it is (readVariation), never recomputed from the previous value. variation="absolute" on the tag wins.
    const attr = attrs.variation;
    for (const measure of spec.measures) {
      const column = previousColumn(answer, measure) || variationColumn(answer, measure);
      if (column && rows.some((row) => row[column] !== undefined)) {
        const index = columns.findIndex((one) => one.key === measure);
        const format = { variation: variationFormat(answer, measure, attr), of: formatOf(attrs, answer, measure) };
        columns.splice(index + 1, 0, { key: `${measure}__change`, label: `${labelOf(answer, measure)} · ${msg('output.change', {}, lang)}`, format, numeric: true, change: { measure } });
      }
    }
    const withChanges = rows.map((row) => {
      const out = { ...row };
      for (const column of columns.filter((one) => one.change)) {
        out[column.key] = readVariation(row, answer, column.change.measure, { attr }).value;
      }
      const link = (attrs.link || '').trim();
      const href = link ? linkOf(link, row, keys) : null;
      if (href && /^https?:\/\//i.test(href) && ctx.linkAllowed(href)) {
        out.__link = href;
      }
      return out;
    });
    const totals = present(attrs, 'totals') ? answerOf(node, 'totals') : null;
    const shown = withChanges.slice(0, maxRows);
    if (shown.length < withChanges.length) {
      problems.push({ level: 'warning', code: 'output-limit', node, message: `${componentName(node)}: ${shown.length} rows of ${withChanges.length} in ${kind === 'xlsx' ? 'the sheet' : 'this output'}: the rest is in the dashboard (max-rows raises it, up to ${CHANNEL_ROWS[kind] ?? '—'}).` });
    }
    return {
      type: 'table', ref: options.ref(node), id: attrs.id || null, title: attrs.title || null, columns, rows: shown, totalRows: withChanges.length,
      total: totals && !totals.missing && !totals.error ? totals.rows?.[0] || null : null,
      note: shown.length < withChanges.length ? msg('output.rows_shown', { shown: shown.length, total: withChanges.length }, lang) : null,
    };
  };

  const record = (node) => {
    const verdict = verdictOf(node, kind);
    if (verdict) {
      verdicts.push({ component: options.ref(node), tag: node.tag, level: verdict.level, ...(verdict.reason ? { reason: verdict.reason } : {}) });
    }
    return verdict;
  };

  // The blocks of a <bi-markdown>, read by the reader of the browser (src/markdown.js): its text becomes blocks and
  // parts, never markup of a channel; each channel escapes every part as it escapes the data
  function markdownBlocks(node) {
    const values = node.children.filter((child) => child.tag === 'bi-value');
    const { blocks } = readMarkdown(sourceOfNode(node));
    const parts = (inlines, style = {}) => {
      const out = [];
      for (const inline of inlines) {
        if (inline.type === 'text') {
          out.push({ text: inline.text, ...style });
        }
        else if (inline.type === 'break') {
          out.push({ text: '\n', ...style });
        }
        else if (inline.type === 'value') {
          const value = values[inline.index];
          out.push(...(value && allowedIn(value, output) ? ctx.valueParts(value, style) : [{ text: '—', ...style }]));
        }
        else if (inline.type === 'strong' || inline.type === 'em') {
          out.push(...parts(inline.children, { ...style, [inline.type]: true }));
        }
        else if (inline.type === 'link') {
          const href = inline.href;
          const mailto = /^mailto:/i.test(href) && isSafeMarkdownLink(href) ? href.slice(7) : null;
          const web = !mailto && /^https?:\/\//i.test(href) && isSafeLink(href) && ctx.linkAllowed(href) ? href : null;
          out.push(...parts(inline.children, web ? { ...style, href: web } : mailto ? { ...style, mailto } : style));
        }
      }
      return out.filter((part) => part.text);
    };
    const block = (item) => {
      if (item.type === 'heading') {
        return { type: 'heading', level: item.level, text: clean(partsText(parts(item.inlines))) };
      }
      if (item.type === 'paragraph') {
        return { type: 'paragraph', parts: parts(item.inlines) };
      }
      if (item.type === 'quote') {
        return { type: 'quote', blocks: item.blocks.map(block) };
      }
      const list = (one) => ({
        type: 'list', ordered: one.ordered, start: one.ordered ? one.start : 1,
        items: one.items.map((entry) => parts(entry.inlines)),
        sub: one.items.map((entry) => (entry.list ? list(entry.list) : null)),
      });
      return list(item);
    };
    return blocks.map(block);
  }

  // The blocks of a list of nodes
  function blocksOf(nodes) {
    const blocks = [];
    const pushKpi = (item) => {
      const last = blocks[blocks.length - 1];
      if (last?.type === 'kpis') {
        last.items.push(item);
      }
      else {
        blocks.push({ type: 'kpis', items: [item] });
      }
    };
    for (const node of nodes) {
      if (node.tag === '#text') {
        if (node.text.trim()) {
          blocks.push({ type: 'paragraph', parts: [{ text: clean(node.text) }] });
        }
        continue;
      }
      if (!allowedIn(node, output) || !isContent(node) || FILTER_TAGS.includes(node.tag)) {
        continue;
      }
      const verdict = record(node);
      if (verdict?.level === 'refused') {
        continue;
      }
      if (HEADINGS[node.tag]) {
        const text = clean(partsText(partsOf(node, ctx)));
        if (text) {
          blocks.push({ type: 'heading', level: HEADINGS[node.tag], text });
        }
      }
      else if (node.tag !== 'bi-value' && isFigure(node.tag)) {
        pushKpi(kpi(node));
      }
      else if (node.tag === 'bi-value') {
        blocks.push({ type: 'paragraph', parts: ctx.valueParts(node) });
      }
      else if (node.tag === 'bi-markdown') {
        blocks.push(...markdownBlocks(node));
      }
      // A chart, or a component of kind table or explore written as a definition with a query of its own
      // (<leaderboard-table>, <period-table>, a table of BIComponents.define): its block, else a table of its answer
      else if (isChart(node.tag) || drawsAnswer(node.tag)) {
        blocks.push(chart(node));
      }
      else if (node.tag === 'bar-chart-grid') {
        for (const query of componentQueries(node, options.state)) {
          const key = queryKey(query.spec);
          const answer = options.errors?.[key] ? { error: options.errors[key].message, key, spec: query.spec } : options.answers?.[key] ? given(key, query.spec) : { missing: true, key, spec: query.spec };
          blocks.push(chart(node, query.attrs, answer));
        }
      }
      else if (node.tag === 'data-table') {
        blocks.push(table(node));
      }
      else if (node.tag === 'tab-group') {
        const sections = node.children.filter((child) => child.tag !== '#text' && allowedIn(child, output) && isContent(child)).map((section) => {
          const heading = section.children.find((child) => HEADINGS[child.tag]);
          return {
            title: heading ? clean(textOf(heading)) : '',
            blocks: blocksOf(section.children.filter((child) => child !== heading)),
          };
        });
        blocks.push({ type: 'tabs', ref: options.ref(node), sections });
      }
      else if (node.tag === 'bi-row') {
        const inner = blocksOf(node.children);
        if (inner.length && inner.every((block) => block.type === 'kpis')) {
          for (const block of inner) {
            for (const item of block.items) {
              pushKpi(item);
            }
          }
        }
        else if (inner.length) {
          blocks.push({ type: 'row', blocks: inner });
        }
      }
      else if (node.tag === 'ul' || node.tag === 'ol') {
        const items = node.children.filter((child) => child.tag === 'li' && allowedIn(child, output)).map((item) => partsOf(item, ctx)).filter((parts) => parts.length);
        if (items.length) {
          blocks.push({ type: 'list', ordered: node.tag === 'ol', items });
        }
      }
      else if (node.tag === 'hr') {
        blocks.push({ type: 'divider' });
      }
      else if (TEXT_BLOCKS.has(node.tag) || (!CONTAINERS.has(node.tag) && !hasBlockChildren(node))) {
        const parts = partsOf(node, ctx);
        if (parts.length) {
          blocks.push({ type: 'paragraph', parts });
        }
      }
      else {
        blocks.push(...blocksOf(node.children));
      }
    }
    return blocks;
  }

  function hasBlockChildren(node) {
    return Array.from(elements(node)).some((child) => CONTAINERS.has(child.tag) || TEXT_BLOCKS.has(child.tag) || HEADINGS[child.tag] || isChart(child.tag) || (child.tag !== 'bi-value' && isFigure(child.tag)) || ['score-card', 'data-table', 'tab-group', 'bi-row', 'ul', 'ol', 'bar-chart-grid', 'bi-markdown'].includes(child.tag));
  }

  const { nodes } = selection(root, output);
  const all = Array.from(elements(root));
  // The title: the attribute, else the first <h1> of the selection, else of the document, else <title>
  const inSelection = (node) => nodes.some((top) => top === node || [...ancestorsOf(node)].includes(top));
  const h1 = all.find((node) => node.tag === 'h1' && inSelection(node) && allowedIn(node, output)) || all.find((node) => node.tag === 'h1');
  const titleTag = all.find((node) => node.tag === 'title');
  const title = (output.attrs.title?.trim()) || (h1 ? clean(textOf(h1)) : '') || (titleTag ? clean(textOf(titleTag)) : '');
  let blocks = blocksOf(nodes);
  // The title is written once, as the heading of the card or the mail
  const firstHeading = blocks.findIndex((block) => block.type === 'heading' && block.level === 1);
  if (firstHeading !== -1 && blocks[firstHeading].text === title) {
    blocks = blocks.filter((_, index) => index !== firstHeading);
  }
  return {
    kind,
    title,
    lang,
    locale,
    timezone,
    selectionText: selectionLine(options.selection || [], lang),
    dataAt: options.computedAt ? msg('output.data_at', { date: dateTimeText(options.computedAt, lang, timezone) }, lang) : '',
    link: options.link || output.attrs.link?.trim() || null,
    blocks,
    // The <bi-value>s of the text, as key figures: { title, value, raw, delta, ... }
    values: values.map(({ node }) => kpi(node)),
    verdicts,
    problems,
  };
}

function* ancestorsOf(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    yield parent;
  }
}

// Every block of a content, tabs and rows opened, in order
export function* flatBlocks(blocks) {
  for (const block of blocks) {
    if (block.type === 'tabs') {
      for (const section of block.sections) {
        yield { type: 'heading', level: 2, text: section.title, fromTab: true };
        yield* flatBlocks(section.blocks);
      }
    }
    else if (block.type === 'row') {
      yield* flatBlocks(block.blocks);
    }
    else {
      yield block;
    }
  }
}

// The lines of a list, with its numbers from `start` and its second level indented under its item: "1. text",
// "   ◦ text". render(parts) writes the text of a channel; indent is what goes before a line of the second level.
export function listLines(block, render, { bullet = '-', indent = '   ' } = {}) {
  const lines = [];
  const number = (list, index) => (list.ordered ? `${(list.start ?? 1) + index}.` : null);
  block.items.forEach((item, index) => {
    lines.push(`${number(block, index) ?? bullet} ${render(item)}`);
    const inner = block.sub?.[index];
    inner?.items.forEach((child, k) => lines.push(`${indent}${number(inner, k) ?? '◦'} ${render(child)}`));
  });
  return lines;
}

// The plain text of a content: title, selection, key figures, the sentence of each chart, tables. The text/plain part
// of the email, the fallback text of the cards, what a screen reader reads.
export function plainText(content, { tables = true } = {}) {
  const lines = [content.title, content.selectionText, content.dataAt].filter(Boolean);
  lines.push('');
  // A link to an address: its text, then the address
  const text = (parts) => parts.map((part) => (part.mailto ? `${part.text} (${part.mailto})` : part.text)).join('');
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === 'heading' && block.text) {
      lines.push('', block.text);
    }
    else if (block.type === 'paragraph') {
      lines.push(text(block.parts));
    }
    else if (block.type === 'list') {
      lines.push(...listLines(block, text));
    }
    else if (block.type === 'quote') {
      lines.push(...plainText({ blocks: block.blocks }, { tables }).trim().split('\n').map((line) => `> ${line}`.trimEnd()));
    }
    else if (block.type === 'kpis') {
      for (const item of block.items) {
        lines.push(`${item.title}: ${item.value}${item.deltaText ? ` (${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ''})` : ''}`);
      }
    }
    else if (block.type === 'chart') {
      lines.push(block.alt);
    }
    else if (block.type === 'table' && tables) {
      if (block.title) {
        lines.push(block.title);
      }
      lines.push(block.columns.map((column) => column.label).join(' | '));
      for (const row of block.rows) {
        lines.push(block.columns.map((column) => cellText(row[column.key], column.format, content.locale)).join(' | '));
      }
      if (block.note) {
        lines.push(block.note);
      }
    }
    else if (block.type === 'unavailable') {
      lines.push(`${block.title ? `${block.title}: ` : ''}${block.message}`);
    }
  }
  if (content.link) {
    lines.push('', `${msg('output.open', {}, content.lang)}: ${content.link}`);
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
