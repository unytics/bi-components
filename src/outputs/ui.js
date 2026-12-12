// The tabs of the outputs in the page (dist/bi-components-outputs.js), loaded by src/components/outputs.js when a
// page declares two outputs or more: Dashboard · Email · Teams · Slack · Chat · Excel · PNG.
//
// Each output tab renders what a render on a server would write, from the same translators (render.js), with the
// default selection of the page (its filters at their defaults, as sent) and the answers of the page's engine. It
// shows a preview (the email as sent, an approximate mock-up of each card), the messages of the validator and the
// sizes, and offers the files. In a sandboxed frame, the Host checks and saves the files (host-bridge.js).
//
// Every text of the data is written with textContent, never as HTML; the email preview is a sandboxed frame, or,
// inside a sandboxed dashboard (whose first script removes every nested frame), the email cleaned by
// sanitizeSnapshot in a shadow root: no script, no event attribute, the styles of the page kept out.
import { msg } from '../i18n.js';
import { saveFile, PNG, XLSX, JSON_TYPE, EML } from '../export.js';
import { planOutputs } from './plan.js';
import { renderOutputs } from './render.js';
import { readOutputs } from './select.js';
import { chartPng, browserPlatform } from './png.js';
import { KIND_LABELS } from './kinds.js';
import { todayIn } from './text.js';
import { base64 } from './mime.js';
import { sanitizeSnapshot } from '../snapshot.js';

const ORDER = ['email', 'teams', 'slack', 'chat', 'xlsx', 'png'];
const CHANNELS = { teams: 'Teams', slack: 'Slack', chat: 'Google Chat' };
const DESIGNERS = {
  teams: 'https://adaptivecards.microsoft.com/designer',
  slack: 'https://app.slack.com/block-kit-builder',
  chat: 'https://addons.gsuite.google.com/uikit/builder',
};
const UI = 'bic-outputs';

const CSS = `
.${UI} { font-family: var(--bic-font, system-ui, sans-serif); color: var(--bic-fg, #141413); margin: 0 0 var(--bic-gap, 1rem); }
.${UI}-bar { display: flex; overflow-x: auto; scrollbar-width: thin; gap: 0; border-bottom: 1px solid var(--bic-border, #e3e0d5); }
.${UI}-bar button { flex: none; min-height: 2.75em; padding: 0 1em; margin: 0 0 -1px; cursor: pointer; white-space: nowrap; font: inherit; color: var(--bic-muted, #73726c); background: none; border: 0; border-bottom: 2px solid transparent; }
.${UI}-bar button[aria-selected="true"] { color: var(--bic-fg, #141413); font-weight: 600; border-bottom-color: var(--bic-primary, #0e7490); }
.${UI}-bar button:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: -2px; }
.${UI}-panel { padding: 1rem 0; display: grid; gap: 1rem; }
.${UI}-panel[hidden] { display: none; }
.${UI}-note { font-size: .875em; color: var(--bic-muted, #73726c); margin: 0; }
.${UI}-row { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.${UI}-row button, .${UI}-row a { font: inherit; font-size: .875em; padding: .4em .8em; border: 1px solid var(--bic-border, #d6d3c8); border-radius: 6px; background: var(--bic-bg, #fff); color: var(--bic-fg, #141413); cursor: pointer; text-decoration: none; }
.${UI}-messages { margin: 0; padding: 0; list-style: none; display: grid; gap: .35rem; font-size: .875em; }
.${UI}-messages li { padding: .4em .6em; border-radius: 6px; background: color-mix(in srgb, currentColor 5%, transparent); cursor: pointer; }
.${UI}-messages li[data-level="error"] { border-left: 3px solid #b42318; }
.${UI}-messages li[data-level="warning"] { border-left: 3px solid #d99a00; }
.${UI}-frame { width: 100%; max-width: 640px; height: 900px; border: 1px solid var(--bic-border, #e3e0d5); border-radius: 8px; background: #f1f0ea; }
.${UI}-preview { box-sizing: border-box; overflow: auto; }
.${UI}-card { max-width: 560px; border: 1px solid #d6d3c8; border-radius: 8px; background: #fff; color: #242424; padding: 14px 16px; font-family: "Segoe UI", system-ui, sans-serif; font-size: 14px; line-height: 1.4; display: grid; gap: 8px; overflow-wrap: anywhere; }
.${UI}-card[data-kind="slack"] { font-family: Lato, system-ui, sans-serif; color: #1d1c1d; }
.${UI}-card[data-kind="chat"] { font-family: Roboto, system-ui, sans-serif; color: #1f1f1f; border-radius: 12px; }
.${UI}-card img { max-width: 100%; height: auto; display: block; }
.${UI}-card table { border-collapse: collapse; width: 100%; font-size: 13px; }
.${UI}-card th, .${UI}-card td { border-bottom: 1px solid #e5e5e5; padding: 4px 6px; text-align: left; }
.${UI}-card td.num, .${UI}-card th.num { text-align: right; font-variant-numeric: tabular-nums; }
.${UI}-cols { display: flex; gap: 12px; flex-wrap: wrap; }
.${UI}-cols > * { flex: 1 1 0; min-width: 90px; }
.${UI}-small { font-size: 12px; color: #616161; }
.${UI}-big { font-size: 22px; font-weight: 700; }
.${UI}-good { color: #15803d; } .${UI}-bad { color: #b42318; }
.${UI}-button { display: inline-block; padding: 5px 12px; border: 1px solid #c7c7c7; border-radius: 4px; font-weight: 600; font-size: 13px; color: inherit; background: #fff; text-decoration: none; cursor: pointer; }
.${UI}-header { font-weight: 700; font-size: 17px; }
.${UI}-section-title { font-weight: 600; font-size: 13px; color: #444746; text-transform: none; }
.${UI}-sheet { overflow-x: auto; }
.${UI}-sheet table { border-collapse: collapse; font-size: .85em; }
.${UI}-sheet th, .${UI}-sheet td { border: 1px solid var(--bic-border, #e3e0d5); padding: 3px 6px; white-space: nowrap; }
.${UI}-images { display: grid; gap: 1rem; }
.${UI}-images img { max-width: 100%; height: auto; border: 1px solid var(--bic-border, #e3e0d5); }
body.${UI}-open > :not(.${UI}):not(example-bar):not(script):not(style) { display: none !important; }
`;

// The page as the tree of tree.js: the light DOM of the body (the components draw in their shadow roots), each element
// numbered, so that a message can point back to it
export function treeFromDom(body) {
  const nodes = [];
  const read = (element, parent) => {
    const node = { tag: element.localName, attrs: {}, children: [], offset: nodes.length, parent };
    nodes.push(element);
    for (const attribute of element.attributes) {
      node.attrs[attribute.name] = attribute.value;
    }
    for (const child of element.childNodes) {
      if (child.nodeType === 3) {
        node.children.push({ tag: '#text', text: child.data, offset: nodes.length, parent: node });
      }
      else if (child.nodeType === 1 && !child.classList.contains(UI) && !['script', 'style', 'template', 'example-bar'].includes(child.localName)) {
        node.children.push(read(child, node));
      }
    }
    return node;
  };
  const html = body.ownerDocument.documentElement;
  const root = { tag: '#root', attrs: {}, children: [], offset: 0, parent: null };
  const top = { tag: 'html', attrs: { lang: html.lang || 'en' }, children: [], offset: 0, parent: root };
  root.children.push(top);
  const title = body.ownerDocument.title;
  if (title) {
    const head = { tag: 'title', attrs: {}, children: [], offset: 0, parent: top };
    head.children.push({ tag: '#text', text: title, offset: 0, parent: head });
    top.children.push(head);
  }
  top.children.push(read(body, top));
  return { root, nodes };
}

const el = (doc, tag, props = {}, ...children) => {
  const element = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') {
      element.textContent = value;
    }
    else if (key === 'class') {
      element.className = value;
    }
    else if (value !== undefined && value !== null && value !== false) {
      element.setAttribute(key, value === true ? '' : value);
    }
  }
  element.append(...children.filter(Boolean));
  return element;
};

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const dataUrl = (bytes) => `data:image/png;base64,${base64(bytes)}`;
const textBytes = (text) => new TextEncoder().encode(text);

// ---- mock-ups: each card drawn from its JSON, approximately -------------------------------------------------------

// Bold, italic and links of a Markdown-like text, as DOM nodes (every character as text)
function inlineNodes(doc, text, { bold, italic, link }) {
  const out = [];
  const pattern = new RegExp(`${link.source}|${bold.source}|${italic.source}`, 'g');
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    out.push(doc.createTextNode(text.slice(last, match.index)));
    const [whole] = match;
    const linkMatch = whole.match(new RegExp(`^${link.source}$`));
    if (linkMatch) {
      const [, first, second] = linkMatch;
      const url = link.urlFirst ? first : second;
      const label = link.urlFirst ? second ?? first : first;
      out.push(/^https:\/\//.test(url) ? el(doc, 'a', { href: url, target: '_blank', rel: 'noopener', text: label }) : doc.createTextNode(label));
    }
    else if (new RegExp(`^${bold.source}$`).test(whole)) {
      out.push(el(doc, 'strong', { text: whole.replace(new RegExp(`^${bold.source}$`), '$1') }));
    }
    else {
      out.push(el(doc, 'em', { text: whole.replace(new RegExp(`^${italic.source}$`), '$1') }));
    }
    last = match.index + whole.length;
  }
  out.push(doc.createTextNode(text.slice(last)));
  return out;
}

const TEAMS_MARKS = { bold: /\*\*([^*]+)\*\*/, italic: /_([^_]+)_/, link: /\[([^\]]+)\]\(([^)\s]+)\)/ };
const SLACK_MARKS = { bold: /\*([^*\n]+)\*/, italic: /_([^_\n]+)_/, link: Object.assign(/<(https:[^|>]+)\|([^>]+)>/, { urlFirst: true }) };

const unTeams = (text) => String(text).replace(/\\([\\*_`[\]#>~|\-+.])/g, '$1');
const unSlack = (text) => String(text).replace(/\u200d/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function chartImage(doc, block, draw) {
  try {
    const drawn = await draw(block, { width: 1000, title: false });
    return el(doc, 'img', { src: dataUrl(drawn.bytes), alt: block.alt || block.title || '' });
  }
  catch (error) {
    return el(doc, 'p', { class: `${UI}-small`, text: block.alt || error.message });
  }
}

// A Teams chart element as a chart block of content.js, to draw it with ECharts
function teamsChartBlock(element) {
  const type = element.type;
  const title = element.title || null;
  const alt = element.fallback?.text || '';
  if (type === 'Chart.Pie' || type === 'Chart.Donut') {
    return { tag: type === 'Chart.Pie' ? 'pie-chart' : 'doughnut-chart', title, alt, categories: element.data.map((item) => item.legend), series: [{ name: title || '', values: element.data.map((item) => item.value) }] };
  }
  if (type === 'Chart.Line' || type === 'Chart.VerticalBar.Grouped') {
    const categories = element.data[0]?.values.map((point) => point.x) || [];
    return { tag: type === 'Chart.Line' ? 'line-chart' : 'bar-chart', stacked: element.stacked ? 'value' : null, title, alt, categories, series: element.data.map((series) => ({ name: series.legend, values: series.values.map((point) => point.y) })) };
  }
  if (type === 'Chart.HorizontalBar.Stacked') {
    const legends = element.data[0]?.data.map((item) => item.legend) || [];
    return { tag: 'bar-chart', horizontal: true, stacked: 'value', title, alt, categories: element.data.map((item) => item.title), series: legends.map((legend, index) => ({ name: legend, values: element.data.map((item) => item.data[index]?.value) })) };
  }
  return { tag: 'bar-chart', horizontal: type === 'Chart.HorizontalBar', title, alt, categories: element.data.map((item) => item.x), series: [{ name: title || '', values: element.data.map((item) => item.y) }] };
}

async function teamsMock(doc, card, draw) {
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'teams' });
  const byId = new Map();
  const render = async (items) => {
    const out = [];
    for (const item of items || []) {
      let node = null;
      if (item.type === 'TextBlock') {
        const size = { Large: '20px', ExtraLarge: '24px', Medium: '16px', Small: '12px' }[item.size] || '14px';
        node = el(doc, 'div', { style: `font-size:${size};${item.weight === 'Bolder' ? 'font-weight:700;' : ''}${item.isSubtle ? 'color:#616161;' : ''}${item.color === 'Good' ? 'color:#15803d;' : item.color === 'Attention' ? 'color:#b42318;' : ''}white-space:pre-line` }, ...inlineNodes(doc, unTeams(item.text), TEAMS_MARKS));
      }
      else if (item.type === 'ColumnSet') {
        node = el(doc, 'div', { class: `${UI}-cols` });
        for (const column of item.columns) {
          node.append(el(doc, 'div', {}, ...await render(column.items)));
        }
      }
      else if (item.type === 'Container') {
        node = el(doc, 'div', { style: 'display:grid;gap:6px' }, ...await render(item.items));
        if (item.isVisible === false) {
          node.hidden = true;
        }
      }
      else if (item.type === 'Table') {
        const table = el(doc, 'table');
        item.rows.forEach((row, index) => {
          const tr = el(doc, 'tr');
          for (const cell of row.cells) {
            const text = cell.items?.[0]?.text ?? '';
            tr.append(el(doc, index === 0 && item.firstRowAsHeader ? 'th' : 'td', { class: cell.items?.[0]?.horizontalAlignment === 'Right' ? 'num' : '', text: unTeams(text) }));
          }
          table.append(tr);
        });
        node = table;
      }
      else if (item.type === 'ActionSet') {
        node = el(doc, 'div', { class: `${UI}-row` });
        for (const action of item.actions) {
          const button = el(doc, 'button', { type: 'button', class: `${UI}-button`, text: action.title });
          button.addEventListener('click', () => {
            for (const target of action.targetElements || []) {
              const shown = byId.get(target.elementId);
              if (shown) {
                shown.hidden = target.isVisible === false;
              }
            }
          });
          node.append(button);
        }
      }
      else if (String(item.type).startsWith('Chart.')) {
        node = el(doc, 'figure', { style: 'margin:0' }, el(doc, 'div', { class: `${UI}-small`, text: item.title || '' }), await chartImage(doc, teamsChartBlock(item), draw));
      }
      if (node) {
        if (item.id) {
          byId.set(item.id, node);
        }
        out.push(node);
      }
    }
    return out;
  };
  box.append(...await render(card.body));
  if (card.actions?.length) {
    box.append(el(doc, 'div', { class: `${UI}-row` }, ...card.actions.map((action) => el(doc, 'a', { class: `${UI}-button`, href: action.url, target: '_blank', rel: 'noopener', text: action.title }))));
  }
  return box;
}

async function slackMock(doc, message, draw) {
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'slack' });
  const mrkdwn = (text, props = {}) => el(doc, 'div', { style: 'white-space:pre-line', ...props }, ...inlineNodes(doc, unSlack(text), SLACK_MARKS));
  for (const block of message.blocks) {
    if (block.type === 'header') {
      box.append(el(doc, 'div', { class: `${UI}-header`, text: block.text.text }));
    }
    else if (block.type === 'context') {
      box.append(el(doc, 'div', { class: `${UI}-small` }, ...block.elements.map((one) => mrkdwn(one.text))));
    }
    else if (block.type === 'section' && block.fields) {
      box.append(el(doc, 'div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' }, ...block.fields.map((field) => mrkdwn(field.text))));
    }
    else if (block.type === 'section') {
      box.append(mrkdwn(block.text.text));
    }
    else if (block.type === 'divider') {
      box.append(el(doc, 'hr', { style: 'border:0;border-top:1px solid #ddd;width:100%' }));
    }
    else if (block.type === 'data_visualization') {
      const chart = block.chart;
      const chartBlock = chart.type === 'pie'
        ? { tag: 'pie-chart', title: block.title, categories: chart.segments.map((one) => one.label), series: [{ name: block.title, values: chart.segments.map((one) => one.value) }] }
        : { tag: { line: 'line-chart', area: 'area-chart' }[chart.type] || 'bar-chart', title: block.title, categories: chart.axis_config.categories, series: chart.series.map((series) => ({ name: series.name, values: series.data.map((point) => point.value) })) };
      box.append(el(doc, 'figure', { style: 'margin:0' }, el(doc, 'div', { style: 'font-weight:700', text: block.title }), await chartImage(doc, chartBlock, draw)));
    }
    else if (block.type === 'table') {
      const table = el(doc, 'table');
      block.rows.forEach((row, index) => {
        table.append(el(doc, 'tr', {}, ...row.map((cell, at) => el(doc, index ? 'td' : 'th', { class: block.column_settings?.[at]?.align === 'right' ? 'num' : '', text: cell.text ?? '' }))));
      });
      box.append(table);
    }
    else if (block.type === 'actions') {
      box.append(el(doc, 'div', { class: `${UI}-row` }, ...block.elements.map((button) => el(doc, 'a', { class: `${UI}-button`, href: button.url, target: '_blank', rel: 'noopener', text: button.text.text }))));
    }
  }
  return box;
}

// The few tags of a Chat card's text (b, i, a, br, font color), copied into DOM nodes; any other tag is its text
function chatText(doc, html) {
  const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  const copy = (node) => {
    if (node.nodeType === 3) {
      return doc.createTextNode(node.data);
    }
    if (node.nodeType !== 1) {
      return null;
    }
    const children = Array.from(node.childNodes).map(copy).filter(Boolean);
    const tag = node.localName;
    if (tag === 'br') {
      return el(doc, 'br');
    }
    if (tag === 'b' || tag === 'i') {
      return el(doc, tag === 'b' ? 'strong' : 'em', {}, ...children);
    }
    if (tag === 'a' && /^https:\/\//.test(node.getAttribute('href') || '')) {
      return el(doc, 'a', { href: node.getAttribute('href'), target: '_blank', rel: 'noopener' }, ...children);
    }
    if (tag === 'font' && /^#[0-9a-f]{6}$/i.test(node.getAttribute('color') || '')) {
      return el(doc, 'span', { style: `color:${node.getAttribute('color')}` }, ...children);
    }
    const span = el(doc, 'span');
    span.append(...children);
    return span;
  };
  return Array.from(parsed.childNodes).map(copy).filter(Boolean);
}

function chatMock(doc, message) {
  const card = message.cardsV2[0].card;
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'chat' });
  box.append(el(doc, 'div', { class: `${UI}-header`, text: card.header.title }));
  if (card.header.subtitle) {
    box.append(el(doc, 'div', { class: `${UI}-small`, text: card.header.subtitle }));
  }
  const widget = (one) => {
    if (one.textParagraph) {
      return el(doc, 'div', {}, ...chatText(doc, one.textParagraph.text));
    }
    if (one.decoratedText) {
      return el(doc, 'div', {},
        one.decoratedText.topLabel ? el(doc, 'div', { class: `${UI}-small` }, ...chatText(doc, one.decoratedText.topLabel)) : null,
        el(doc, 'div', { style: 'font-size:16px' }, ...chatText(doc, one.decoratedText.text)),
        one.decoratedText.bottomLabel ? el(doc, 'div', { class: `${UI}-small` }, ...chatText(doc, one.decoratedText.bottomLabel)) : null);
    }
    if (one.columns) {
      return el(doc, 'div', { class: `${UI}-cols` }, ...one.columns.columnItems.map((column) => el(doc, 'div', {}, ...column.widgets.map(widget))));
    }
    if (one.grid) {
      const grid = el(doc, 'div', { style: `display:grid;grid-template-columns:repeat(${one.grid.columnCount},1fr);gap:4px;font-size:13px` });
      grid.append(...one.grid.items.map((item, index) => el(doc, 'div', { style: `padding:3px 4px;border-bottom:1px solid #eee;${index < one.grid.columnCount ? 'font-weight:600' : ''}`, text: item.title })));
      return el(doc, 'div', {}, one.grid.title ? el(doc, 'div', { class: `${UI}-section-title`, text: one.grid.title }) : null, grid);
    }
    if (one.divider) {
      return el(doc, 'hr', { style: 'border:0;border-top:1px solid #ddd;width:100%' });
    }
    if (one.buttonList) {
      return el(doc, 'div', { class: `${UI}-row` }, ...one.buttonList.buttons.map((button) => el(doc, 'a', { class: `${UI}-button`, href: button.onClick.openLink.url, target: '_blank', rel: 'noopener', text: button.text })));
    }
    return null;
  };
  for (const section of card.sections) {
    const part = el(doc, 'div', { style: 'display:grid;gap:8px;border-top:1px solid #eee;padding-top:8px' });
    if (section.header) {
      part.append(el(doc, 'div', { class: `${UI}-section-title` }, ...chatText(doc, section.header)));
    }
    part.append(...section.widgets.map(widget).filter(Boolean));
    box.append(part);
  }
  return box;
}

// ---- the tabs -----------------------------------------------------------------------------------------------------

export function mountOutputs({ document: doc = globalThis.document, dashboard = () => globalThis.dashboard } = {}) {
  const lang = doc.documentElement.lang || 'en';
  const embedded = doc.querySelector('meta[name="bi-components"]')?.content === 'embedded';
  const style = el(doc, 'style', { 'data-bic-outputs': '' });
  style.textContent = CSS;
  doc.head.append(style);
  const box = el(doc, 'div', { class: UI });
  const bar = el(doc, 'div', { class: `${UI}-bar`, role: 'tablist', 'aria-label': msg('output.outputs', {}, lang) });
  box.append(bar);
  // At the top of the page, after the bar of an example of the site (docs/examples/example-bar.js) when there is one
  const intro = Array.from(doc.body.children).find((child) => child.localName === 'example-bar');
  if (intro) {
    intro.after(box);
  }
  else {
    doc.body.prepend(box);
  }
  let tabs = [];
  let state = null;  // { tree, nodes, plan, answers, result } of the default selection

  const draw = async (block, options) => {
    const echarts = await globalThis.BIComponents.echarts();
    return chartPng(block, { ...options, platform: browserPlatform(echarts) });
  };

  // The answers of the default selection, asked of the page's engine once
  async function answer() {
    if (state) {
      return state;
    }
    const { root, nodes } = treeFromDom(doc.body);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const today = todayIn(timezone);
    const plan = planOutputs(root, { today, timezone });
    const answers = {};
    const errors = {};
    const engine = dashboard();
    await Promise.all(plan.queries.map(async (query) => {
      try {
        const result = await engine.query(query.spec);
        answers[query.key] = { rows: result?.rows || [], meta: result?.meta || {} };
      }
      catch (error) {
        errors[query.key] = { message: String(error?.message || error) };
      }
    }));
    const file = { version: 1, computed_at: new Date().toISOString(), as_of: today, answers, errors };
    const result = await renderOutputs(root, file, { today, timezone, allowErrors: true, png: draw });
    state = { root, nodes, result, timezone };
    return state;
  }

  const save = async (name, type, bytes, sandboxContent) => {
    const engine = dashboard();
    if (embedded) {
      await engine.download?.({ name, type, content: sandboxContent() });
    }
    else {
      await saveFile({ name, type, content: bytes }, doc);
    }
  };

  function panelFor(output) {
    const panel = el(doc, 'div', { class: `${UI}-panel`, role: 'tabpanel', hidden: true });
    let filled = false;
    panel.fill = async () => {
      if (filled) {
        return;
      }
      filled = true;
      panel.append(el(doc, 'p', { class: `${UI}-note`, text: `${msg('output.rendering', {}, lang)}…` }));
      try {
        const { result, nodes } = await answer();
        panel.replaceChildren(...await panelContent(output, result, nodes));
      }
      catch (error) {
        panel.replaceChildren(el(doc, 'p', { class: `${UI}-note`, text: error.message }));
      }
    };
    return panel;
  }

  async function panelContent(output, result, nodes) {
    const report = result.report.outputs.find((one) => one.name === output.name);
    const data = result.results[output.name];
    const files = result.files.filter((file) => report?.files.includes(file.name));
    const out = [el(doc, 'p', { class: `${UI}-note`, text: msg('output.default_selection', {}, lang) })];
    if (!report?.ok) {
      out.push(el(doc, 'p', { class: `${UI}-note`, text: msg('output.not_rendered', {}, lang) }));
    }
    // Messages: counts, then each one; a click shows the component in the dashboard
    const counts = (level) => report.verdicts.filter((verdict) => verdict.level === level).length;
    const sizes = report.size && report.limit ? ` · ${msg('output.size', { size: kb(report.size), limit: kb(report.limit) }, lang)}` : report.size ? ` · ${kb(report.size)}` : '';
    out.push(el(doc, 'p', { class: `${UI}-note`, text: `${msg('output.messages', { passes: counts('pass'), simplified: counts('simplified'), refused: counts('refused') }, lang)}${sizes}` }));
    const list = el(doc, 'ul', { class: `${UI}-messages` });
    for (const one of report.messages) {
      const item = el(doc, 'li', { 'data-level': one.level, text: `${one.level === 'error' ? '✖' : '⚠'} ${one.message}` });
      item.addEventListener('click', () => {
        const target = one.offset !== undefined ? nodes[one.offset] : null;
        if (target) {
          select(0);
          target.scrollIntoView({ block: 'center' });
        }
      });
      list.append(item);
    }
    if (report.messages.length) {
      out.push(list);
    }
    const row = el(doc, 'div', { class: `${UI}-row` });
    const downloads = { append: (...items) => row.append(...items.filter(Boolean)) };
    const button = (label, action) => {
      const one = el(doc, 'button', { type: 'button', text: label });
      one.addEventListener('click', () => action(one));
      return one;
    };
    // In a frame, a Host that takes no file (embedDashboard without `downloads`) gets no download button
    const canSave = !embedded || typeof dashboard()?.download === 'function';
    const saveButton = (label, action) => (canSave ? button(label, action) : null);
    if (report.ok && data) {
      if (['teams', 'slack', 'chat'].includes(output.kind)) {
        const json = `${JSON.stringify(output.kind === 'teams' ? data.card : data.payload, null, 2)}\n`;
        downloads.append(
          saveButton(`${msg('output.download', {}, lang)} ${output.kind}.json`, () => save(`${output.kind}.json`, JSON_TYPE, textBytes(json), () => json)),
          button(msg('output.copy', {}, lang), async (one) => {
            await navigator.clipboard?.writeText(json);
            one.textContent = msg('output.copied', {}, lang);
          }),
          el(doc, 'a', { href: DESIGNERS[output.kind], target: '_blank', rel: 'noopener', text: msg('output.designer', {}, lang) }),
        );
        if (output.kind === 'teams') {
          const message = `${JSON.stringify(data.payload, null, 2)}\n`;
          downloads.append(saveButton(`${msg('output.download', {}, lang)} teams.message.json`, () => save('teams.message.json', JSON_TYPE, textBytes(message), () => message)));
        }
        out.push(el(doc, 'p', { class: `${UI}-note`, text: msg('output.approximate', { channel: CHANNELS[output.kind] }, lang) }));
        out.push(output.kind === 'teams' ? await teamsMock(doc, data.card, draw) : output.kind === 'slack' ? await slackMock(doc, data.payload, draw) : chatMock(doc, data.payload));
      }
      else if (output.kind === 'email') {
        const eml = files.find((file) => file.name === 'email.eml');
        const emailJson = () => JSON.stringify({
          subject: data.subject,
          html: data.html,
          text: data.text,
          lang,
          images: data.images.map((image) => ({ contentId: image.contentId, filename: image.filename, content: dataUrl(image.bytes) })),
          attachments: data.attachments.map((file) => (file.type === XLSX ? { filename: file.filename, type: XLSX, content: JSON.stringify({ sheets: file.tables }) } : { filename: file.filename, type: PNG, content: dataUrl(file.bytes) })),
        });
        downloads.append(
          saveButton(`${msg('output.download', {}, lang)} email.eml`, () => save('email.eml', EML, eml.bytes, emailJson)),
          ...(!embedded ? [saveButton(`${msg('output.download', {}, lang)} email.html`, () => save('email.html', 'text/html', textBytes(data.html), () => data.html))] : []),
        );
        // The email as sent, its images in place of their cid:
        let html = data.html;
        for (const image of data.images) {
          html = html.split(`cid:${image.contentId}`).join(dataUrl(image.bytes));
        }
        out.push(el(doc, 'div', { class: `${UI}-note`, text: `${data.subject}${data.attachments.length ? ` · ${data.attachments.map((file) => file.filename).join(', ')}` : ''}` }));
        if (embedded) {
          const preview = el(doc, 'div', { class: `${UI}-frame ${UI}-preview`, role: 'document', 'aria-label': data.subject });
          preview.attachShadow({ mode: 'open' }).innerHTML = sanitizeSnapshot(html);
          out.push(preview);
        }
        else {
          out.push(el(doc, 'iframe', { class: `${UI}-frame`, sandbox: '', srcdoc: html, title: data.subject }));
        }
      }
      else if (output.kind === 'xlsx') {
        const file = files.find((one) => one.type === XLSX);
        downloads.append(saveButton(`${msg('output.download', {}, lang)} ${file.name}`, () => save(file.name, XLSX, file.bytes, () => JSON.stringify({ sheets: data.tables }))));
        for (const sheet of data.tables) {
          const table = el(doc, 'table');
          table.append(el(doc, 'tr', {}, ...sheet.columns.map((column) => el(doc, 'th', { text: column.label }))));
          for (const row of sheet.rows.slice(0, 5)) {
            table.append(el(doc, 'tr', {}, ...sheet.columns.map((column) => el(doc, 'td', { text: row[column.key] === null || row[column.key] === undefined ? '' : String(row[column.key]) }))));
          }
          out.push(el(doc, 'div', { class: `${UI}-sheet` }, el(doc, 'p', { class: `${UI}-note`, text: `${msg('output.sheet', {}, lang)}: ${sheet.name} (${sheet.rows.length})` }), table));
        }
      }
      else if (output.kind === 'png') {
        const images = el(doc, 'div', { class: `${UI}-images` });
        for (const image of data.images) {
          downloads.append(saveButton(`${msg('output.download', {}, lang)} ${image.filename}`, () => save(image.filename, PNG, image.bytes, () => dataUrl(image.bytes))));
          images.append(el(doc, 'figure', { style: 'margin:0' }, el(doc, 'img', { src: dataUrl(image.bytes), alt: image.alt, width: image.width / 2 }), el(doc, 'figcaption', { class: `${UI}-note`, text: image.alt })));
        }
        out.push(images);
      }
    }
    out.splice(1, 0, row);
    return out;
  }

  function select(index) {
    tabs.forEach((tab, at) => {
      tab.button.setAttribute('aria-selected', String(at === index));
      tab.button.tabIndex = at === index ? 0 : -1;
      if (tab.panel) {
        tab.panel.hidden = at !== index;
      }
    });
    doc.body.classList.toggle(`${UI}-open`, index !== 0);
    if (index !== 0) {
      tabs[index].panel.fill();
    }
  }

  function build() {
    const outputs = readOutputs(treeFromDom(doc.body).root).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const several = (kind) => outputs.filter((one) => one.kind === kind).length > 1;
    for (const tab of tabs) {
      tab.panel?.remove();
    }
    bar.replaceChildren();
    tabs = [{ button: el(doc, 'button', { type: 'button', role: 'tab', text: KIND_LABELS.dashboard }), panel: null }];
    for (const output of outputs) {
      tabs.push({ output, button: el(doc, 'button', { type: 'button', role: 'tab', text: several(output.kind) && output.id ? `${KIND_LABELS[output.kind]} · ${output.id}` : KIND_LABELS[output.kind] }), panel: panelFor(output) });
    }
    tabs.forEach((tab, index) => {
      bar.append(tab.button);
      if (tab.panel) {
        box.append(tab.panel);
      }
      tab.button.addEventListener('click', () => select(index));
      tab.button.addEventListener('keydown', (event) => {
        const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next !== undefined) {
          event.preventDefault();
          const at = (next + tabs.length) % tabs.length;
          select(at);
          tabs[at].button.focus();
        }
      });
    });
    select(0);
  }

  build();
  return {
    refresh() {
      state = null;
      build();
    },
    unmount() {
      box.remove();
      style.remove();
      doc.body.classList.remove(`${UI}-open`);
    },
  };
}
