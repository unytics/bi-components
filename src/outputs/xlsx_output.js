// A content (content.js) as an Excel file: one sheet per selected chart or table (its rows as the engine answered
// them, every one), a "Key figures" sheet for the score cards, and an "About" sheet (title, selection, data at,
// link, contents). Tab names prefix the sheet names. Values only: xlsx.js writes no formula. Pure module.
import { msg } from '../i18n.js';
import { columnLabel, titleify } from '../format.js';
import { formatOf, variationFormat } from '../answer.js';
import { xlsxFiles, zip, uniqueSheetNames } from '../xlsx.js';
import { safeUrl } from './escape.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// A variation in a sheet: a ratio in "pct"; absolute, in the format of its measure, or in points on a measure of
// format pct, its value x 100 (`scale`) written "+2.0 pts"
export function variationCell(variation, measureFormat) {
  if (variation !== 'absolute') {
    return { format: 'pct', scale: 1 };
  }
  return measureFormat === 'pct' ? { format: '+0.0 "pts";-0.0 "pts";0.0 "pts"', scale: 100 } : { format: measureFormat || undefined, scale: 1 };
}

const scaled = (value, scale) => (scale !== 1 && typeof value === 'number' ? value * scale : value);

// The columns of the rows of a chart, as its answer describes them: its dimensions, then its measures, then the
// columns of their period compared with and of their variation (roles previous and variation)
function chartSheet(block) {
  const answer = { columns: block.columns || [] };
  const measures = block.spec?.measures || [];
  const roled = (column) => column.role === 'previous' || column.role === 'variation';
  const ordered = [
    ...answer.columns.filter((column) => !measures.includes(column.name) && !roled(column)),
    ...answer.columns.filter((column) => measures.includes(column.name)),
    ...answer.columns.filter(roled),
  ];
  const lang = block.lang;
  const columns = ordered.map((column) => {
    const key = column.name;
    if (!roled(column)) {
      return { key, label: columnLabel(answer, key, { spec: block.spec, lang }), format: formatOf(answer, key) ?? undefined, scale: 1 };
    }
    const measure = column.of;
    const word = column.role === 'previous' ? msg('chart.comparison', {}, lang) : msg('output.change', {}, lang);
    const label = column.label || `${columnLabel(answer, measure)} (${word})`;
    if (column.role === 'previous') {
      return { key, label, format: formatOf(answer, measure) ?? undefined, scale: 1 };
    }
    return { key, label, ...variationCell(variationFormat(answer, measure, block.attrs?.variation), formatOf(answer, measure)) };
  });
  const rows = (block.rows || []).map((row) => Object.fromEntries(columns.map(({ key, scale }) => [key, scaled(row[key], scale)])));
  return { columns: columns.map(({ key, label, format }) => ({ key, label, ...(format ? { format } : {}) })), rows };
}

// The columns of a table: the column of a variation ({ variation, of } in content.js) in its format of a sheet
function tableSheet(block) {
  const columns = block.columns.map(({ key, label, format }) => (format && typeof format === 'object'
    ? { key, label, ...variationCell(format.variation, format.of) }
    : { key, label, format, scale: 1 }));
  const rows = (block.total ? [...block.rows, block.total] : block.rows).map(({ __link, ...row }) => {
    const out = { ...row };
    for (const { key, scale } of columns) {
      out[key] = scaled(out[key], scale);
    }
    return out;
  });
  return { columns: columns.map(({ key, label, format }) => ({ key, label, format })), rows };
}

export function xlsxSheets(content) {
  const { lang } = content;
  const sheets = [];
  const figures = [];
  const contents = [];
  let heading = '';
  let count = 0;
  const walk = (blocks, prefix) => {
    for (const block of blocks) {
      if (block.type === 'heading') {
        heading = block.text;
      }
      else if (block.type === 'kpis') {
        figures.push(...block.items);
      }
      else if (block.type === 'chart' || block.type === 'table') {
        count += 1;
        const base = block.title || (block.id ? titleify(block.id.replace(/[-_]+/g, ' ')) : '') || heading || `${block.type === 'chart' ? 'Chart' : 'Table'} ${count}`;
        const name = prefix ? `${prefix} · ${base}` : base;
        sheets.push({ name, ...(block.type === 'chart' ? chartSheet({ ...block, lang }) : tableSheet(block)) });
        contents.push(name);
      }
      else if (block.type === 'tabs') {
        for (const section of block.sections) {
          walk(section.blocks, section.title || prefix);
        }
      }
      else if (block.type === 'row') {
        walk(block.blocks, prefix);
      }
    }
  };
  walk(content.blocks, '');
  // The values written in the text (<bi-value>): their text is not in the file, their figures are
  figures.push(...(content.values || []));
  const out = [];
  if (figures.length) {
    out.push({
      name: msg('output.key_figures', {}, lang),
      columns: [
        { key: 'title', label: msg('output.title', {}, lang) },
        { key: 'value', label: msg('output.value', {}, lang) },
        { key: 'change', label: msg('output.change', {}, lang), format: 'pct' },
        { key: 'compared', label: msg('output.compared', {}, lang) },
      ],
      rows: figures.map((item) => {
        const { scale } = variationCell(item.variation, item.format);
        return { title: item.title, value: item.raw, change: scaled(item.delta ?? null, scale), compared: item.compareLabel || null, __format: item.format };
      }),
    });
    // The change in the format its figures share (a ratio, points, a currency); figures of different ones keep
    // their values without a format
    const changes = new Set(figures.filter((item) => item.delta !== null && item.delta !== undefined).map((item) => variationCell(item.variation, item.format).format));
    if (changes.size === 1) {
      out[0].columns[2].format = Array.from(changes)[0];
    }
    else if (changes.size > 1) {
      delete out[0].columns[2].format;
    }
    // A value keeps the format of its card when all cards share one
    const shared = new Set(figures.map((item) => item.format || ''));
    if (shared.size === 1) {
      out[0].columns[1].format = figures[0].format;
    }
    contents.unshift(out[0].name);
  }
  out.push(...sheets);
  const about = [
    [msg('output.title', {}, lang), content.title],
    [msg('output.selection', {}, lang), content.selectionText || msg('output.default_selection', {}, lang)],
    [msg('output.data_at', { date: '' }, lang).replace(/[\s:]+$/, ''), content.dataAt.replace(/^[^0-9]*/, '') || null],
    [msg('output.rendered_at', {}, lang), content.renderedAt || null],
    ...(safeUrl(content.link) ? [[msg('output.open', {}, lang), safeUrl(content.link)]] : []),
    [msg('output.contents', {}, lang), contents.join(', ')],
  ];
  out.push({ name: msg('output.about', {}, lang), columns: [{ key: 'name', label: '' }, { key: 'value', label: '' }], rows: about.map(([name, value]) => ({ name, value })) });
  return out.map(({ name, columns, rows }) => ({ name, columns, rows: rows.map(({ __format, ...row }) => row) }));
}

// { bytes, sheets: [names], tables: [{ name, columns, rows }] }: tables is what the Host of a sandboxed frame takes to
// write the same file (it never takes a ZIP from a frame)
export async function renderXlsx(content) {
  const sheets = xlsxSheets(content);
  const files = xlsxFiles({ sheets });
  const names = uniqueSheetNames(sheets.map((sheet) => sheet.name));
  return { bytes: await zip(files), sheets: names, tables: sheets.map((sheet, index) => ({ ...sheet, name: names[index] })) };
}
