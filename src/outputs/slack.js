// A content (content.js) as a Slack message for a bot (chat.postMessage): Block Kit with the charts Slack draws itself
// (data_visualization, 2 per message) and native tables (table block). No image. Pure module.
import { msg } from '../i18n.js';
import { escapeSlack, plainText, clip, safeUrl } from './escape.js';
import { cellText, flatBlocks, listLines, mergeParts, plainText as contentText, tidy } from './content.js';
import { LIMITS } from './kinds.js';

const mrkdwn = (text) => ({ type: 'mrkdwn', text: clip(text, LIMITS.slackText) });
const section = (text) => ({ type: 'section', text: mrkdwn(text) });
const context = (texts) => ({ type: 'context', elements: texts.map((text) => mrkdwn(text)) });
const short = (value) => plainText(value, LIMITS.slackLabel) || '—';
// A value as the chart shows it on hover: no cents past 100 (524727.8 is 524728)
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? (Math.abs(value) >= 100 ? Math.round(value) : tidy(value)) : 0);

// The parts of a text in mrkdwn, each value escaped; a link as <url|text>
function mrkdwnOf(parts) {
  return mergeParts(parts).map((part) => {
    if (part.text === '\n') {
      return '\n';
    }
    let text = escapeSlack(part.text);
    if (part.code) {
      text = `\`${part.text.replace(/`/g, "'")}\``;
    }
    if (part.strong) {
      text = `*${text}*`;
    }
    if (part.em) {
      text = `_${text}_`;
    }
    if (part.mailto) {
      // An address with a character of the markup of Slack is written as text
      return /[<>|&\s]/.test(part.mailto) ? `${text} (${escapeSlack(part.mailto)})` : `<mailto:${part.mailto}|${text.replace(/\|/g, '¦')}>`;
    }
    const href = safeUrl(part.href);
    return href ? `<${href}|${text.replace(/\|/g, '¦')}>` : text;
  }).join('');
}

// The lines of the text of a quote, in mrkdwn: its paragraphs, lists and headings
function quoteLines(blocks) {
  const lines = [];
  for (const block of blocks) {
    if (lines.length) {
      lines.push('');
    }
    if (block.type === 'heading') {
      lines.push(`*${escapeSlack(block.text)}*`);
    }
    else if (block.type === 'paragraph') {
      lines.push(...mrkdwnOf(block.parts).split('\n'));
    }
    else if (block.type === 'list') {
      lines.push(...listLines(block, mrkdwnOf, { bullet: '•', indent: '    ' }));
    }
    else if (block.type === 'quote') {
      lines.push(...quoteLines(block.blocks));
    }
  }
  return lines;
}

// A data_visualization block, or null when Slack cannot draw this chart
function chartBlock(block) {
  const title = plainText(block.title || block.series[0]?.name || '', LIMITS.slackTitle) || '—';
  if (['pie-chart', 'doughnut-chart'].includes(block.tag)) {
    let segments = block.categories.map((label, index) => ({ label: short(label), value: number(block.series[0]?.values[index]) })).filter((segment) => segment.value > 0);
    if (segments.length > LIMITS.slackSeries) {
      const rest = segments.slice(LIMITS.slackSeries - 1).reduce((sum, segment) => sum + segment.value, 0);
      segments = [...segments.slice(0, LIMITS.slackSeries - 1), { label: 'Other', value: rest }];
    }
    return segments.length ? { type: 'data_visualization', title, chart: { type: 'pie', segments } } : null;
  }
  const type = { 'line-chart': 'line', 'area-chart': 'area' }[block.tag] || 'bar';
  // (a definition draws as bars when its shape is horizontal bars: Slack's charts have no orientation)
  if (!(['bar-chart', 'line-chart', 'area-chart', 'histogram-chart'].includes(block.tag) || block.shape === 'horizontal-bars') || !block.categories.length) {
    return null;
  }
  // Categories: 20 at most (the last ones of a time series: the most recent), unique once cut to 20 characters
  const from = ['line-chart', 'area-chart'].includes(block.tag) ? Math.max(0, block.categories.length - LIMITS.slackPoints) : 0;
  const seen = new Set();
  const categories = block.categories.slice(from, from + LIMITS.slackPoints).map((label) => {
    let text = short(label);
    for (let index = 2; seen.has(text); index += 1) {
      text = `${clip(short(label), LIMITS.slackLabel - String(index).length - 1)} ${index}`;
    }
    seen.add(text);
    return text;
  });
  const names = new Set();
  const series = block.series.slice(0, LIMITS.slackSeries).map((item) => {
    let name = short(item.name);
    for (let index = 2; names.has(name); index += 1) {
      name = `${clip(short(item.name), LIMITS.slackLabel - 2)} ${index}`;
    }
    names.add(name);
    return { name, data: categories.map((label, index) => ({ label, value: number(item.values[from + index]) })) };
  });
  return { type: 'data_visualization', title, chart: { type, series, axis_config: { categories } } };
}

// A table block: a header row, then rows of raw_text (numbers already formatted, as on the dashboard)
function tableBlock(columns, rows, { total, locale, budget }) {
  const kept = columns.slice(0, LIMITS.slackTableColumns);
  const cell = (text) => ({ type: 'raw_text', text: plainText(text, 200) || ' ' });
  const lines = [kept.map((column) => cell(column.label))];
  let chars = kept.reduce((sum, column) => sum + column.label.length, 0);
  let cut = false;
  for (const row of [...rows, ...(total ? [total] : [])]) {
    const line = kept.map((column) => cell(cellText(row[column.key], column.format, locale)));
    const size = line.reduce((sum, one) => sum + one.text.length, 0);
    if (lines.length >= LIMITS.slackTableRows || chars + size > budget) {
      cut = true;
      break;
    }
    chars += size;
    lines.push(line);
  }
  return {
    block: { type: 'table', rows: lines, column_settings: kept.map((column) => (column.numeric ? { align: 'right' } : { is_wrapped: true })) },
    chars,
    cut,
  };
}

export function slackMessage(content, { text: notification = null } = {}) {
  const { lang, locale } = content;
  const problems = [];
  const blocks = [{ type: 'header', text: { type: 'plain_text', text: plainText(content.title, 150) || ' ', emoji: false } }];
  const meta = [content.selectionText, content.dataAt].filter(Boolean).map((text) => escapeSlack(text));
  if (meta.length) {
    blocks.push(context(meta));
  }
  let charts = 0;
  let tableChars = 0;
  const pushTable = (columns, rows, options = {}) => {
    const budget = LIMITS.slackTableCharacters - tableChars;
    if (options.title) {
      blocks.push(section(`*${escapeSlack(options.title)}*`));
    }
    if (budget < 50) {
      problems.push({ level: 'warning', code: 'output-limit', message: `${options.title || 'A table'}: left out, the tables of a Slack message hold ${LIMITS.slackTableCharacters} characters at most.` });
      return;
    }
    const { block, chars, cut } = tableBlock(columns, rows, { total: options.total, locale, budget });
    tableChars += chars;
    blocks.push(block);
    if (cut) {
      problems.push({ level: 'warning', code: 'output-limit', message: `${options.title || 'A table'}: cut to ${block.rows.length - 1} rows in Slack (${LIMITS.slackTableCharacters} characters across the tables of a message).` });
    }
    if (options.note || cut) {
      blocks.push(context([escapeSlack(options.note || msg('output.rows_shown', { shown: block.rows.length - 1, total: rows.length }, lang))]));
    }
  };
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === 'heading') {
      if (block.text) {
        blocks.push(section(`*${escapeSlack(block.text)}*`));
      }
    }
    else if (block.type === 'paragraph') {
      blocks.push(section(mrkdwnOf(block.parts)));
    }
    else if (block.type === 'list') {
      blocks.push(section(listLines(block, mrkdwnOf, { bullet: '•', indent: '    ' }).join('\n')));
    }
    else if (block.type === 'quote') {
      blocks.push(section(quoteLines(block.blocks).map((line) => `>${line ? ` ${line}` : ''}`).join('\n')));
    }
    else if (block.type === 'kpis') {
      for (let start = 0; start < block.items.length; start += LIMITS.slackFields) {
        blocks.push({
          type: 'section',
          fields: block.items.slice(start, start + LIMITS.slackFields).map((item) => mrkdwn(
            `${escapeSlack(item.title)}\n*${escapeSlack(item.value)}*${item.deltaText ? `  ${escapeSlack(item.deltaText)}${item.compareLabel ? ` ${escapeSlack(item.compareLabel)}` : ''}` : ''}${item.unavailable ? `\n${escapeSlack(item.unavailable)}` : ''}`,
          )),
        });
      }
    }
    else if (block.type === 'chart') {
      const drawn = charts < LIMITS.slackCharts ? chartBlock(block) : null;
      if (drawn) {
        charts += 1;
        blocks.push(drawn);
        blocks.push(context([escapeSlack(block.alt)]));
      }
      else if (block.categories?.length && block.series?.length) {
        // A chart Slack cannot draw here (a waterfall, a third chart): its values as a table
        const columns = [{ key: 'label', label: block.categoryLabel || msg('output.title', {}, lang) }, ...block.series.map((item, index) => ({ key: `s${index}`, label: item.name, format: item.format, numeric: true }))];
        const rows = block.categories.map((label, index) => Object.fromEntries([['label', label], ...block.series.map((item, at) => [`s${at}`, item.values[index]])]));
        pushTable(columns, rows, { title: block.title });
      }
      else {
        blocks.push(section(escapeSlack(block.alt)));
      }
    }
    else if (block.type === 'table') {
      pushTable(block.columns, block.rows, { title: block.title, total: block.total, note: block.note });
    }
    else if (block.type === 'unavailable') {
      blocks.push(section(`:warning: ${escapeSlack(`${block.title ? `${block.title}: ` : ''}${block.message}`)}`));
    }
    else if (block.type === 'divider') {
      blocks.push({ type: 'divider' });
    }
  }
  const link = safeUrl(content.link);
  if (link) {
    blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: msg('output.open', {}, lang) }, url: link }] });
  }
  if (blocks.length > LIMITS.slackBlocks) {
    problems.push({ level: 'error', code: 'output-limit', message: `The Slack message has ${blocks.length} blocks, for ${LIMITS.slackBlocks} at most: take components out of include.` });
  }
  // text: the notification and what a client without blocks shows; by default the title and the first key figure
  const first = Array.from(flatBlocks(content.blocks)).find((block) => block.type === 'kpis')?.items[0];
  const text = clip(notification || `${content.title}${first ? ` · ${first.title}: ${first.value}` : ''}`, 300);
  return { message: { text: escapeSlack(text), blocks }, problems };
}

// { payload, text, problems }: payload is the body of chat.postMessage, without channel (the host sets it)
export function renderSlack(content, options = {}) {
  const { message, problems } = slackMessage(content, options);
  return { payload: message, text: contentText(content), size: new TextEncoder().encode(JSON.stringify(message)).length, problems };
}
