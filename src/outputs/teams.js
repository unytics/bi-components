// A content (content.js) as a Microsoft Teams message: an Adaptive Card 1.5, with the charts Teams draws itself
// (Chart.VerticalBar, Chart.Line, Chart.Pie...), each with a text fallback. Posted by the host through a Workflows
// webhook ({ type: 'message', attachments: [...] }), 28 KB at most. Pure module.
import { msg } from '../i18n.js';
import { escapeTeams, plainText, safeUrl } from './escape.js';
import { cellText, flatBlocks, listLines, mergeParts, tidy } from './content.js';
import { formatValue } from '../format.js';
import { LIMITS } from './kinds.js';

const CARD_TYPE = 'application/vnd.microsoft.card.adaptive';

const textBlock = (text, extra = {}) => ({ type: 'TextBlock', text, wrap: true, ...extra });

// The parts of a text in the Markdown of Teams, each value escaped
function markdown(parts) {
  return mergeParts(parts).map((part) => {
    if (part.text === '\n') {
      return '\n\n';
    }
    let text = escapeTeams(part.text);
    if (part.strong) {
      text = `**${text}**`;
    }
    if (part.em) {
      text = `_${text}_`;
    }
    // (Teams links no mail address: its text, then the address)
    if (part.mailto) {
      return `${text} (${escapeTeams(part.mailto)})`;
    }
    const href = safeUrl(part.href);
    return href ? `[${text}](${href})` : text;
  }).join('');
}

const label = (value) => plainText(value, 60);

// The colours of the series, in the order of the theme (theme.css, --bic-palette): a card takes no CSS colour,
// only the names Teams allows, so each is the closest one. Teal, grey, amber, orange, violet, green, blue, pink,
// olive, brick.
export const TEAMS_COLORS = Object.freeze(['categoricalTeal', 'divergingGray', 'categoricalMarigold', 'divergingRed', 'categoricalPurple',
  'categoricalGreen', 'categoricalBlue', 'categoricalRed', 'categoricalLime', 'divergingMaroon']);
const colorOf = (index) => TEAMS_COLORS[index % TEAMS_COLORS.length];

// A value as Teams shows it on hover: no cents past 100 (524727.8 is 524728)
const amount = (value) => {
  const number = tidy(value ?? 0);
  return Math.abs(number) >= 100 ? Math.round(number) : number;
};

// Teams writes one label per point under the x axis of categories, and hides them all when they do not fit. Past
// 12 points, a time series gives its days as ISO dates: Teams then draws a time axis, with a few dates of its own
export const TEAMS_POINTS = 12;
export function axisLabels(categories, days = null) {
  return categories.length > TEAMS_POINTS && days?.length === categories.length ? [...days] : categories.map(label);
}

// The unit of a format (€, %, $...), for the title of the value axis: Teams writes its numbers bare
function unitOf(format, locale) {
  if (!format) {
    return '';
  }
  return String(formatValue(1, format, { locale }) ?? '').replace(/[\d\s.,\u00a0\u202f+\u2212-]/g, '');
}

// A chart in the elements of Teams, or null when it has none (then a table)
function chartElement(block, lang, locale) {
  const fallback = textBlock(block.alt, { isSubtle: true });
  const base = { ...(block.title ? { title: plainText(block.title, 100) } : {}), fallback };
  const main = block.series.filter((series) => series.kind !== 'comparison' || block.series.length > 1);
  const unit = unitOf(block.format || main[0]?.format, locale);
  const axis = unit ? { yAxisTitle: plainText(main.length === 1 && main[0].name ? `${main[0].name} (${unit})` : unit, 60) } : {};
  const xs = axisLabels(block.categories, block.days);
  const points = (series) => xs.map((x, index) => ({ x, y: amount(series.values[index]) }));
  switch (block.tag) {
    case 'bar-chart':
    case 'histogram-chart': {
      // Shares of 100%: the stacked bars of Teams, each row as long as the others
      if (block.horizontal && block.stacked === 'percent' && main.length > 1) {
        return { type: 'Chart.HorizontalBar.Stacked', ...base, data: block.categories.map((category, index) => ({ title: label(category), data: main.map((series, at) => ({ legend: label(series.name), value: amount(series.values[index]), color: colorOf(at) })) })) };
      }
      // Several series, horizontal: the stacked horizontal bars of Teams are always shares of their row (their
      // displayMode is not honoured), their lengths not comparable. So horizontal bars on one scale of the total of
      // each row (of the first series, side by side), then the value of each series, a line per row
      if (block.horizontal && main.length > 1) {
        const total = Boolean(block.stacked);
        const lengths = block.categories.map((_, index) => (total ? main.reduce((sum, series) => sum + (series.values[index] ?? 0), 0) : main[0].values[index]));
        const format = main[0].format;
        // The split, one line per row: lighter than a table (28 KB a card)
        const facts = block.categories.map((category, index) => ({
          title: escapeTeams(plainText(category, 40)),
          value: escapeTeams([...main.map((series) => `${plainText(series.name, 30)} ${cellText(series.values[index], series.format, locale)}`),
            ...(total ? [`${msg('output.total', {}, lang)} ${cellText(lengths[index], format, locale)}`] : [])].join(' · ')),
        }));
        return [
          { type: 'Chart.HorizontalBar', ...base, ...(unit ? { yAxisTitle: plainText(total ? `${msg('output.total', {}, lang)} (${unit})` : `${main[0].name} (${unit})`, 60) } : {}), color: colorOf(0), data: block.categories.map((category, index) => ({ x: label(category), y: amount(lengths[index]) })) },
          { type: 'FactSet', spacing: 'Small', facts },
        ];
      }
      // Several series, vertical: bars on one scale, stacked or side by side
      if (main.length > 1 || block.stacked) {
        return { type: 'Chart.VerticalBar.Grouped', ...base, ...axis, ...(block.stacked ? { stacked: true } : {}), data: main.map((series, at) => ({ legend: label(series.name), color: colorOf(at), values: points(series) })) };
      }
      return { type: block.horizontal ? 'Chart.HorizontalBar' : 'Chart.VerticalBar', ...base, ...axis, color: colorOf(0), data: points(main[0] || { values: [] }) };
    }
    case 'funnel-chart':
      return { type: 'Chart.HorizontalBar', ...base, color: colorOf(0), data: points(block.series[0]) };
    case 'line-chart':
    case 'area-chart':
      return { type: 'Chart.Line', ...base, ...axis, data: block.series.map((series, at) => ({ legend: label(series.name), color: colorOf(at), values: points(series) })) };
    case 'pie-chart':
    case 'doughnut-chart':
      return {
        type: block.tag === 'pie-chart' ? 'Chart.Pie' : 'Chart.Donut',
        ...base,
        data: block.categories.map((category, index) => ({ legend: label(category), value: amount(block.series[0]?.values[index]), color: colorOf(index) })).filter((item) => item.value > 0),
      };
    default:
      return null;
  }
}

// A Table (Adaptive Cards 1.5): the header, the rows, the total
function tableElement(columns, rows, { title, total, note, locale, maxColumns = LIMITS.teamsColumns } = {}) {
  const kept = columns.slice(0, maxColumns);
  const cell = (text, column, header = false) => ({
    type: 'TableCell',
    items: [textBlock(escapeTeams(text), { ...(column.numeric ? { horizontalAlignment: 'Right' } : {}), ...(header ? { weight: 'Bolder' } : {}) })],
  });
  const line = (row) => ({ type: 'TableRow', cells: kept.map((column) => cell(cellText(row[column.key], column.format, locale), column)) });
  const out = [];
  if (title) {
    out.push(textBlock(escapeTeams(title), { weight: 'Bolder' }));
  }
  out.push({
    type: 'Table',
    columns: kept.map((column) => ({ width: column.numeric ? 1 : 2 })),
    firstRowAsHeader: true,
    gridStyle: 'accent',
    rows: [
      { type: 'TableRow', style: 'accent', cells: kept.map((column) => cell(column.label, column, true)) },
      ...rows.map(line),
      ...(total ? [line(total)] : []),
    ],
  });
  if (note) {
    out.push(textBlock(escapeTeams(note), { isSubtle: true, size: 'Small' }));
  }
  return out;
}

function kpiColumns(items) {
  const sets = [];
  for (let index = 0; index < items.length; index += 3) {
    sets.push({
      type: 'ColumnSet',
      columns: items.slice(index, index + 3).map((item) => ({
        type: 'Column',
        width: 'stretch',
        items: [
          textBlock(escapeTeams(item.title), { isSubtle: true, size: 'Small' }),
          textBlock(escapeTeams(item.value), { size: 'ExtraLarge', weight: 'Bolder', spacing: 'None' }),
          ...(item.deltaText ? [textBlock(escapeTeams(`${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ''}`), { size: 'Small', spacing: 'None', color: item.tone === 'good' ? 'Good' : item.tone === 'bad' ? 'Attention' : 'Default' })] : []),
          ...(item.unavailable ? [textBlock(escapeTeams(item.unavailable), { size: 'Small', color: 'Attention' })] : []),
        ],
      })),
    });
  }
  return sets;
}

export function teamsCard(content) {
  const { lang, locale } = content;
  let counter = 0;
  const elements = (blocks) => {
    const out = [];
    for (const block of blocks) {
      if (block.type === 'heading') {
        out.push(textBlock(escapeTeams(block.text), { weight: 'Bolder', size: block.level <= 2 ? 'Medium' : 'Default', spacing: 'Medium' }));
      }
      else if (block.type === 'paragraph') {
        out.push(textBlock(markdown(block.parts)));
      }
      else if (block.type === 'list') {
        const lines = listLines(block, markdown, { indent: '\u00a0\u00a0\u00a0' });
        if (block.sub?.some(Boolean)) {
          // A second level as lines of their own, with ◦: nested Markdown lists are not drawn alike by every client,
          // and a line under an item of a Markdown list would join it
          lines.forEach((line, index) => out.push(textBlock(line, index ? { spacing: 'None' } : {})));
        }
        else {
          out.push(textBlock(lines.join('\n')));
        }
      }
      else if (block.type === 'quote') {
        out.push({ type: 'Container', style: 'emphasis', items: elements(block.blocks) });
      }
      else if (block.type === 'kpis') {
        out.push(...kpiColumns(block.items));
      }
      else if (block.type === 'chart') {
        const chart = chartElement(block, lang, locale);
        if (chart) {
          out.push(...[chart].flat());
        }
        else if (block.tag === 'waterfall-chart') {
          const columns = [{ key: 'label', label: block.categoryLabel || msg('output.title', {}, lang) }, { key: 'value', label: block.series[0].name, numeric: true, format: block.series[0].format }];
          out.push(...tableElement(columns, block.categories.map((category, index) => ({ label: category, value: block.series[0].values[index] })), { title: block.title, locale }));
        }
        else {
          out.push(textBlock(escapeTeams(block.alt)));
        }
      }
      else if (block.type === 'table') {
        out.push(...tableElement(block.columns, block.rows, { title: block.title, total: block.total, note: block.note, locale }));
      }
      else if (block.type === 'unavailable') {
        out.push(textBlock(escapeTeams(`${block.title ? `${block.title}: ` : ''}${block.message}`), { color: 'Attention' }));
      }
      else if (block.type === 'divider') {
        out.push({ type: 'Container', separator: true, items: [] });
      }
      else if (block.type === 'row') {
        out.push({ type: 'ColumnSet', columns: block.blocks.map((inner) => ({ type: 'Column', width: 'stretch', items: elements([inner]) })) });
      }
      else if (block.type === 'tabs') {
        // One container per section, the first shown; a row of buttons shows one and hides the others
        counter += 1;
        const ids = block.sections.map((_, index) => `tab-${counter}-${index + 1}`);
        out.push({
          type: 'ActionSet',
          actions: block.sections.map((section, index) => ({
            type: 'Action.ToggleVisibility',
            title: plainText(section.title || `${index + 1}`, 40),
            targetElements: ids.map((id, other) => ({ elementId: id, isVisible: other === index })),
          })),
        });
        block.sections.forEach((section, index) => {
          out.push({ type: 'Container', id: ids[index], isVisible: index === 0, items: [textBlock(escapeTeams(section.title), { weight: 'Bolder' }), ...elements(section.blocks)] });
        });
      }
    }
    return out;
  };
  const body = [
    textBlock(escapeTeams(content.title), { size: 'Large', weight: 'Bolder', style: 'heading' }),
    ...(content.selectionText ? [textBlock(escapeTeams(content.selectionText), { isSubtle: true, spacing: 'None' })] : []),
    ...(content.dataAt ? [textBlock(escapeTeams(content.dataAt), { isSubtle: true, size: 'Small', spacing: 'None' })] : []),
    ...elements(content.blocks),
  ];
  const link = safeUrl(content.link);
  const card = {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.5',
    ...(lang ? { lang } : {}),
    msteams: { width: 'Full' },
    body,
    ...(link ? { actions: [{ type: 'Action.OpenUrl', title: msg('output.open', {}, lang), url: link }] } : {}),
  };
  return card;
}

// The body a Workflows webhook takes: a message holding the card
export const teamsMessage = (card) => ({ type: 'message', attachments: [{ contentType: CARD_TYPE, contentUrl: null, content: card }] });

// { card, payload, size, problems }
export function renderTeams(content) {
  const card = teamsCard(content);
  const payload = teamsMessage(card);
  const size = new TextEncoder().encode(JSON.stringify(payload)).length;
  const problems = [];
  if (size > LIMITS.teamsCard) {
    problems.push({ level: 'error', code: 'output-limit', message: `The Teams card weighs ${(size / 1024).toFixed(1)} KB, for ${LIMITS.teamsCard / 1024} KB at most: take a component out of include, or lower max-rows.` });
  }
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === 'table' && block.columns.length > LIMITS.teamsColumns) {
      problems.push({ level: 'warning', code: 'output-limit', message: `${block.id ? `#${block.id}` : 'A table'}: ${LIMITS.teamsColumns} columns of ${block.columns.length} in Teams, the first ones.` });
    }
  }
  return { card, payload, size, limit: LIMITS.teamsCard, problems };
}

