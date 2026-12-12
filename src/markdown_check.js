// What the validator says about <bi-markdown> and <bi-value> (src/validate.js): where they are, what the text holds
// that the subset does not read, links, sizes, entities, and figures typed by hand. Pure module, browser and Node.
// python/src/bi_components/_markdown_check.py is the same, line for line (tests/fixtures/validate_dashboard.json).
//
// checkMarkdown(root, html, { manifest, figures }) -> [{ level, code, line, tag, attribute, message }]
import { MAX_CHARS, VALUE, inlinesOf, isSafeMarkdownLink, readMarkdown } from './markdown.js';
import { ancestors, elements, lineOf, textOf } from './outputs/tree.js';

// A block of text never goes inside these: they hold a sentence, not blocks
const PHRASING = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'a', 'strong', 'b', 'em', 'i', 'li', 'td', 'th', 'label', 'button', 'summary', 'figcaption', 'dt', 'dd', 'caption', 'code', 'small', 'q', 'cite', 'blockquote', 'pre']);
// A value written right in one of these stands alone, without a sentence
const BLOCKS = new Set(['#root', 'html', 'body', 'bi-dashboard', 'section', 'div', 'article', 'header', 'footer', 'aside', 'main', 'nav', 'details', 'bi-row', 'tab-group', 'form']);
// The named entities the outputs read (decodeEntities): any other reads differently in a browser and in an output
const ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos', 'nbsp']);
// Above, a warning; above the second, an error
const MANY_VALUES = 20;
const TOO_MANY_VALUES = 100;
// What to write instead of an element inside <bi-markdown>
const INSTEAD = {
  b: 'Write **bold**.', strong: 'Write **bold**.', i: 'Write *italic*.', em: 'Write *italic*.',
  a: 'Write [text](https://...).', br: 'Write a \\ at the end of the line.', p: 'Leave a blank line between paragraphs.',
  ul: 'Start each line with "- ".', ol: 'Start each line with "1. ".', li: 'Start the line with "- " or "1. ".',
  h1: 'Start the line with "# ".', h2: 'Start the line with "## ".', h3: 'Start the line with "### ".', h4: 'Start the line with "#### ".',
  h5: 'Start the line with "##### ".', h6: 'Start the line with "###### ".', blockquote: 'Start each line with "> ".',
};
const HIDDEN = new Set(['script', 'style', 'template']);
// A figure: digits with their separators, a currency sign before or after, a % after
const FIGURE = /(?:[€$£¥][   ]?)?[0-9](?:[0-9]|[.,   ](?=[0-9]))*(?:[   ]?(?:%|€|\$|£))?/g;

// 23412 -> "23,412"
const grouped = (number) => String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// The source of a block of the tree, as the component reads it from the page (markdownSource)
export function sourceOfNode(node) {
  let source = '';
  for (const child of node.children) {
    if (child.tag === '#text') {
      source += child.text.split(VALUE).join('');
    }
    else if (child.tag === 'bi-value') {
      source += VALUE;
    }
    else {
      source += textOf(child).split(VALUE).join('');
    }
  }
  return source;
}

// The figures typed in a text: a number of four digits or more, or with a currency sign or %, that is not a year
// (1900 to 2100), part of a date (2026-12-01, 01/12/2026) or an ordinal (1st, 2nd, 3e)
export function typedFigures(text) {
  const found = [];
  for (const match of text.matchAll(FIGURE)) {
    const written = match[0].trim();
    const before = text[match.index - 1] ?? '';
    const after = text[match.index + match[0].length] ?? '';
    const digits = written.replace(/[^0-9]/g, '');
    const unit = /[€$£¥%]/.test(written);
    const integer = written.replace(/[€$£¥%   ]/g, '').split(/[.,]/)[0];
    if (/[-/0-9]/.test(before) || /^[-/][0-9]/.test(text.slice(match.index + match[0].length, match.index + match[0].length + 2)) || /[A-Za-zÀ-ɏ]/.test(after) || /[A-Za-z]/.test(before)) {
      continue;
    }
    if (!unit && /^[0-9]{4}$/.test(written) && Number(written) >= 1900 && Number(written) <= 2100) {
      continue;
    }
    if (unit || digits.length >= 4 || integer.length >= 4) {
      found.push(written);
    }
  }
  return found;
}

export function checkMarkdown(root, html, { manifest, figures = false } = {}) {
  const problems = [];
  const add = (level, code, offset, tag, attribute, message, line = null) => {
    problems.push({ level, code, line: line ?? lineOf(html, offset), ...(tag ? { tag } : {}), ...(attribute ? { attribute } : {}), message });
  };
  const component = (tag) => Boolean(manifest?.tags?.[tag]) && manifest.tags[tag].kind !== 'layout';
  for (const node of elements(root)) {
    if (node.tag === 'bi-value') {
      const show = (node.attrs.show || '').trim();
      if (['change', 'previous'].includes(show) && !Object.hasOwn(node.attrs, 'compare')) {
        add('error', 'missing-attribute', node.offset, 'bi-value', 'compare', `show="${show}" needs compare: compare="year", or show="value".`);
      }
      const parent = node.parent?.tag || '#root';
      if (BLOCKS.has(parent)) {
        add('warning', 'value-placement', node.offset, 'bi-value', null, `<bi-value> alone ${parent === '#root' || parent === 'body' || parent === 'html' ? 'in the page' : `in <${parent}>`}: a value goes in a sentence (<bi-markdown>, <p>, <li>). A <score-card> gives a figure its label.`);
      }
      continue;
    }
    if (node.tag !== 'bi-markdown') {
      continue;
    }
    const holder = [...ancestors(node)].find((parent) => PHRASING.has(parent.tag) || parent.tag === 'bi-markdown' || component(parent.tag));
    if (holder) {
      add('error', 'markdown-placement', node.offset, 'bi-markdown', null, `<bi-markdown> inside <${holder.tag}>: a block of text goes where a block goes (the page, a <section>, a tab, a <bi-row>).`);
    }
    let values = 0;
    for (const child of node.children) {
      if (child.tag === '#text') {
        // Named entities: the browser knows two thousand, the outputs six
        const end = html.indexOf('<', child.offset + 1);
        const raw = html.slice(child.offset, end === -1 ? html.length : end);
        for (const match of raw.matchAll(/&([A-Za-z][A-Za-z0-9]*);/g)) {
          if (!ENTITIES.has(match[1].toLowerCase())) {
            add('warning', 'markdown-entity', child.offset + match.index, 'bi-markdown', null, `${match[0]} in <bi-markdown>: write the character itself, or its number (&#...;). The outputs read six named entities only: &amp; &lt; &gt; &quot; &apos; &nbsp;.`);
          }
        }
      }
      else if (child.tag === 'bi-value') {
        values += 1;
      }
      else {
        const hidden = HIDDEN.has(child.tag);
        const instead = hidden ? 'Write the Markdown directly in <bi-markdown>, with &lt; before a letter.' : INSTEAD[child.tag] || 'A < before a letter starts a tag: write &lt;.';
        add('error', 'markdown-tag', child.offset, child.tag, null, `<${child.tag}> inside <bi-markdown>: only <bi-value> is read there; ${hidden ? 'its text is not shown' : 'its text is shown'}. ${instead}`);
      }
    }
    const tree = readMarkdown(sourceOfNode(node));
    const first = node.children[0];
    const base = lineOf(html, first ? first.offset : node.offset);
    const at = (block) => base + block.line;
    if (!tree.blocks.length) {
      add('warning', 'markdown-empty', node.offset, 'bi-markdown', null, '<bi-markdown> is empty: write its text, or remove it.');
    }
    if (tree.truncated) {
      add('error', 'markdown-size', node.offset, 'bi-markdown', null, `${grouped(tree.length)} characters in this <bi-markdown>, ${grouped(MAX_CHARS)} at most: the rest is not shown. Split it, or say less.`);
    }
    if (values > TOO_MANY_VALUES || values > MANY_VALUES) {
      add(values > TOO_MANY_VALUES ? 'error' : 'warning', 'markdown-values', node.offset, 'bi-markdown', null, `${values} <bi-value> in one <bi-markdown>${values > TOO_MANY_VALUES ? `, ${TOO_MANY_VALUES} at most` : ''}: each is a query. A <data-table> may say it better.`);
    }
    for (const note of tree.notes) {
      add('warning', note.code, 0, 'bi-markdown', null, note.code === 'markdown-table'
        ? 'A Markdown table is shown as text in <bi-markdown>: a <data-table> shows rows from the engine.'
        : 'An image in <bi-markdown> is not shown, only its text: nothing is loaded.', base + note.line);
    }
    for (const { node: inline, block } of inlinesOf(tree.blocks)) {
      if (inline.type === 'link' && !isSafeMarkdownLink(inline.href)) {
        const text = inline.children.filter((child) => child.type === 'text').map((child) => child.text).join('');
        add('error', 'markdown-link', 0, 'bi-markdown', null, `[${text}](${inline.href.slice(0, 60)}${inline.href.length > 60 ? '...' : ''}): a link goes to https:, http: or mailto: only. It is shown as text.`, at(block));
      }
      if (figures && inline.type === 'text') {
        for (const figure of typedFigures(inline.text)) {
          add('warning', 'markdown-figure', 0, 'bi-markdown', null, `"${figure}" in the text of <bi-markdown>: a figure typed by hand goes stale. <bi-value measure="..."> asks the engine.`, at(block));
        }
      }
    }
  }
  return problems;
}
