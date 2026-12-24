// A content (content.js) as a Google Chat message (cardsV2), posted by the host through an incoming webhook or a Chat
// app. Google Chat draws no chart and takes no image here: charts become text bars, tables a grid. Pure module.
import { msg } from '../i18n.js';
import { escapeGoogleChat, plainText, clip, safeUrl } from './escape.js';
import { cellText, flatBlocks, listLines } from './content.js';
import { LIMITS } from './kinds.js';
import { formatValue } from '../format.js';

const paragraph = (text) => ({ textParagraph: { text } });
const TONES = { good: '#15803d', bad: '#b42318', warn: '#b45309' };
const BAR = '█';

// The parts of a text in the HTML subset of Chat cards, each value escaped
function htmlOf(parts) {
  return parts.map((part) => {
    if (part.text === '\n') {
      return '<br>';
    }
    let text = escapeGoogleChat(part.text);
    if (part.strong) {
      text = `<b>${text}</b>`;
    }
    if (part.em) {
      text = `<i>${text}</i>`;
    }
    // The change of a <bi-value> in its color (its sign says it without the color)
    if (part.tone && TONES[part.tone]) {
      text = `<font color="${TONES[part.tone]}">${text}</font>`;
    }
    if (part.mailto) {
      return `${text} (${escapeGoogleChat(part.mailto)})`;
    }
    const href = safeUrl(part.href);
    return href ? `<a href="${escapeGoogleChat(href)}">${text}</a>` : text;
  }).join('');
}

// Text bars: "Label  ████████ 1,234": the first series, 10 bars at most, in a monospace-free layout
function textBars(block, locale) {
  const series = block.series[0];
  if (!series) {
    return escapeGoogleChat(block.alt);
  }
  const values = block.categories.map((label, index) => ({ label, value: series.values[index] })).slice(0, LIMITS.googleChatBars);
  const max = Math.max(...values.map((item) => Math.abs(item.value ?? 0)), 0) || 1;
  const pie = ['pie', 'doughnut'].includes(block.shape);
  const sum = pie ? values.reduce((total, item) => total + (item.value ?? 0), 0) || 1 : 1;
  const lines = values.map((item, index) => {
    const width = Math.max(item.value ? 1 : 0, Math.round((Math.abs(item.value ?? 0) / max) * 12));
    const share = pie ? ` (${formatValue((item.value ?? 0) / sum, 'pct', { locale })})` : block.shares ? ` (${formatValue(block.shares[index], 'pct', { locale })})` : '';
    return `${escapeGoogleChat(clip(item.label, 24))}<br><font color="#0e7490">${BAR.repeat(width)}</font> <b>${escapeGoogleChat(cellText(item.value, series.format, locale))}</b>${share}`;
  });
  return lines.join('<br>');
}

// A line chart in text: first, last, lowest and highest values of each series
function sparkline(block, locale) {
  const blocks = '▁▂▃▄▅▆▇█';
  return block.series.slice(0, 3).map((series) => {
    const values = series.values.filter((value) => typeof value === 'number');
    if (!values.length) {
      return escapeGoogleChat(series.name);
    }
    const low = Math.min(...values);
    const high = Math.max(...values);
    const spark = values.slice(-24).map((value) => blocks[high === low ? 3 : Math.round(((value - low) / (high - low)) * 7)]).join('');
    const first = cellText(values[0], series.format, locale);
    const last = cellText(values[values.length - 1], series.format, locale);
    return `<b>${escapeGoogleChat(series.name)}</b><br><font color="#0e7490">${spark}</font><br>${escapeGoogleChat(block.categories[0] ?? '')}: ${escapeGoogleChat(first)} · ${escapeGoogleChat(block.categories[block.categories.length - 1] ?? '')}: <b>${escapeGoogleChat(last)}</b>`;
  }).join('<br>');
}

// A grid: a header row then rows, 3 columns and 10 rows at most
function grid(columns, rows, { title, total, locale }) {
  const kept = columns.slice(0, LIMITS.googleChatGridColumns);
  const item = (text, header = false) => ({ title: clip(plainText(text) || '—', 60), ...(header ? { textAlignment: 'START' } : {}) });
  const items = [
    ...kept.map((column) => item(column.label, true)),
    ...[...rows, ...(total ? [total] : [])].flatMap((row) => kept.map((column) => item(cellText(row[column.key], column.format, locale)))),
  ];
  return { grid: { ...(title ? { title: plainText(title, 100) } : {}), columnCount: kept.length, borderStyle: { type: 'STROKE', cornerRadius: 4 }, items } };
}

export function googleChatMessage(content) {
  const { lang, locale } = content;
  const sections = [];
  let current = { widgets: [] };
  const start = (header = null, collapsible = false) => {
    if (current.widgets.length) {
      sections.push(current);
    }
    current = { ...(header ? { header: escapeGoogleChat(clip(header, 100)) } : {}), ...(collapsible ? { collapsible: true, uncollapsibleWidgetsCount: 2 } : {}), widgets: [] };
  };
  const push = (widget) => current.widgets.push(widget);
  const walk = (blocks) => {
    for (const block of blocks) {
      if (block.type === 'heading') {
        start(block.text);
      }
      else if (block.type === 'paragraph') {
        push(paragraph(htmlOf(block.parts)));
      }
      else if (block.type === 'list') {
        push(paragraph(listLines(block, htmlOf, { bullet: '•', indent: '&nbsp;&nbsp;&nbsp;' }).join('<br>')));
      }
      else if (block.type === 'quote') {
        // A quote in italics: Chat cards have no quote
        for (const inner of block.blocks) {
          if (inner.type === 'paragraph') {
            push(paragraph(`<i>${htmlOf(inner.parts)}</i>`));
          }
          else if (inner.type === 'list') {
            push(paragraph(`<i>${listLines(inner, htmlOf, { bullet: '•', indent: '&nbsp;&nbsp;&nbsp;' }).join('<br>')}</i>`));
          }
          else if (inner.type === 'heading') {
            push(paragraph(`<i><b>${escapeGoogleChat(inner.text)}</b></i>`));
          }
        }
      }
      else if (block.type === 'kpis') {
        // Two key figures per columns widget (Chat draws two columns at most)
        const figure = (item) => ({
          decoratedText: {
            topLabel: escapeGoogleChat(item.title),
            text: `<b>${escapeGoogleChat(item.value)}</b>`,
            ...(item.deltaText || item.unavailable ? { bottomLabel: escapeGoogleChat(item.unavailable || `${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ''}`) } : {}),
          },
        });
        for (let at = 0; at < block.items.length; at += 2) {
          const pair = block.items.slice(at, at + 2);
          push(pair.length === 1 ? figure(pair[0]) : {
            columns: { columnItems: pair.map((item) => ({ horizontalSizeStyle: 'FILL_AVAILABLE_SPACE', horizontalAlignment: 'START', verticalAlignment: 'CENTER', widgets: [figure(item)] })) },
          });
        }
      }
      else if (block.type === 'chart') {
        if (block.title) {
          push(paragraph(`<b>${escapeGoogleChat(block.title)}</b>`));
        }
        if (block.shape === 'steps') {
          const columns = [{ key: 'label', label: block.categoryLabel || msg('output.title', {}, lang) }, { key: 'value', label: block.series[0].name, format: block.series[0].format, numeric: true }];
          push(grid(columns, block.categories.slice(0, 10).map((label, index) => ({ label, value: block.series[0].values[index] })), { locale }));
        }
        else if (['lines', 'areas'].includes(block.shape)) {
          push(paragraph(sparkline(block, locale)));
        }
        else {
          push(paragraph(textBars(block, locale)));
        }
      }
      else if (block.type === 'table') {
        push(grid(block.columns, block.rows.slice(0, LIMITS.googleChatBars), { title: block.title, total: block.total, locale }));
        const hidden = block.totalRows - Math.min(block.rows.length, LIMITS.googleChatBars);
        if (hidden > 0) {
          push(paragraph(`<i>${escapeGoogleChat(msg('output.rows_shown', { shown: Math.min(block.rows.length, LIMITS.googleChatBars), total: block.totalRows }, lang))}</i>`));
        }
      }
      else if (block.type === 'tabs') {
        for (const tab of block.sections) {
          start(tab.title, true);
          walk(tab.blocks);
        }
        start();
      }
      else if (block.type === 'row') {
        walk(block.blocks);
      }
      else if (block.type === 'unavailable') {
        push(paragraph(`<font color="#b3261e">${escapeGoogleChat(`${block.title ? `${block.title}: ` : ''}${block.message}`)}</font>`));
      }
      else if (block.type === 'divider') {
        push({ divider: {} });
      }
    }
  };
  if (content.note) {
    push(paragraph(escapeGoogleChat(content.note)));
  }
  walk(content.blocks);
  const link = safeUrl(content.link);
  if (link) {
    push({ buttonList: { buttons: [{ text: msg('output.open', {}, lang), onClick: { openLink: { url: link } } }] } });
  }
  start();
  const header = { title: plainText(content.title, 200) || ' ', ...(content.selectionText || content.dataAt ? { subtitle: plainText([content.selectionText, content.dataAt].filter(Boolean).join(' · '), 200) } : {}) };
  return {
    text: escapeGoogleChat(clip(`${content.title}${content.selectionText ? ` · ${content.selectionText}` : ''}`, 300)),
    cardsV2: [{ cardId: 'bi-components', card: { header, sections } }],
  };
}

export function renderGoogleChat(content) {
  const message = googleChatMessage(content);
  const size = new TextEncoder().encode(JSON.stringify(message)).length;
  const widgets = message.cardsV2[0].card.sections.reduce((sum, one) => sum + one.widgets.length, 0);
  const problems = [];
  if (size > LIMITS.googleChatBytes) {
    problems.push({ level: 'error', code: 'output-limit', message: `The Google Chat message weighs ${(size / 1024).toFixed(1)} KB, for ${Math.round(LIMITS.googleChatBytes / 1024)} KB at most: take components out of include, or lower max-rows.` });
  }
  if (widgets > LIMITS.googleChatWidgets) {
    problems.push({ level: 'error', code: 'output-limit', message: `The Google Chat card has ${widgets} widgets, for ${LIMITS.googleChatWidgets} at most: take components out of include.` });
  }
  return { payload: message, size, problems };
}
