// A content (content.js) as an Excel file: one sheet per selected chart or table (its rows as the engine answered
// them, every one), a "Key figures" sheet for the score cards, and an "About" sheet (title, selection, data at,
// link, contents). Tab names prefix the sheet names. Values only: xlsx.js writes no formula. Pure module.
import { msg } from '../i18n.js';
import { titleify } from '../format.js';
import { displayName } from '../query_spec.js';
import { xlsxFiles, zip, uniqueSheetNames } from '../xlsx.js';
import { safeUrl } from './escape.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// The columns of the rows of a chart: its dimensions, then its measures, then what else the engine answered
function chartColumns(block) {
  const rows = block.rows || [];
  const measures = block.spec?.measures || [];
  const keys = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!keys.includes(key)) {
        keys.push(key);
      }
    }
  }
  const ordered = [...keys.filter((key) => !measures.includes(key) && !keys.some((other) => measures.includes(other) && key.startsWith(`${other}_`))), ...measures.filter((key) => keys.includes(key)), ...keys.filter((key) => !measures.includes(key) && measures.some((measure) => key.startsWith(`${measure}_`)))];
  const labels = block.meta?.labels || {};
  const formats = block.meta?.formats || {};
  return ordered.map((key) => {
    const measure = measures.find((name) => key === name || key.startsWith(`${name}_`));
    const variation = measure && key.endsWith('_variation');
    return {
      key,
      label: labels[key] || (measure && key !== measure ? `${labels[measure] || displayName(measure)} (${key.slice(measure.length + 1).replace(/_/g, ' ')})` : displayName(key)),
      format: variation ? 'pct' : measure ? formats[measure] : undefined,
    };
  });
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
        if (block.type === 'chart') {
          sheets.push({ name, columns: chartColumns(block), rows: block.rows || [] });
        }
        else {
          const rows = block.total ? [...block.rows, block.total] : block.rows;
          sheets.push({ name, columns: block.columns.map(({ key, label, format }) => ({ key, label, format })), rows: rows.map(({ __link, ...row }) => row) });
        }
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
      rows: figures.map((item) => ({ title: item.title, value: item.raw, change: item.delta, compared: item.compareLabel || null, __format: item.format })),
    });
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
