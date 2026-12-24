// A content (content.js) as an email: HTML made for mailboxes (600 px, tables for layout, inline styles, system fonts,
// charts as PNG parts referenced by cid:, no script, no SVG, no data: address, no external image), its plain-text
// alternative, and its subject. mime.js writes the message (.eml). Pure module; the images come from a function.
import { msg } from '../i18n.js';
import { escapeHtml, safeUrl } from './escape.js';
import { cellText, plainText } from './content.js';
import { LIMITS } from './kinds.js';

const WIDTH = 600;
const PAD = 24;
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const C = { text: '#141413', muted: '#5f5e58', line: '#e3e0d5', soft: '#f6f5f0', page: '#f1f0ea', accent: '#0e7490', good: '#15803d', bad: '#b42318', warn: '#b45309' };

const style = (rules) => Object.entries(rules).map(([key, value]) => `${key}:${value}`).join(';');
const P = style({ margin: '0 0 12px', 'font-family': FONT, 'font-size': '15px', 'line-height': '22px', color: C.text });

function inline(parts) {
  return parts.map((part) => {
    if (part.text === '\n') {
      return '<br>';
    }
    let html = escapeHtml(part.text);
    if (part.code) {
      html = `<code style="font-family:Consolas,Menlo,monospace;font-size:13px">${html}</code>`;
    }
    if (part.strong) {
      html = `<strong>${html}</strong>`;
    }
    if (part.em) {
      html = `<em>${html}</em>`;
    }
    // A value of <bi-value> colored by its rule, a change by its direction (its sign says it without the color)
    if (part.tone && C[part.tone]) {
      html = `<span style="color:${C[part.tone]}">${html}</span>`;
    }
    if (part.mailto) {
      return `<a href="mailto:${escapeHtml(part.mailto)}" style="color:${C.accent}">${html}</a>`;
    }
    const href = safeUrl(part.href);
    return href ? `<a href="${escapeHtml(href)}" style="color:${C.accent}">${html}</a>` : html;
  }).join('');
}

// The content id of an image, unique in the message
const cidOf = (index) => `chart-${index}@bi-components`;

// { subject, preheader, html, text, images: [{ contentId, filename, bytes, alt, width, height }], problems }
// png(block, width) -> { bytes, width, height, alt }: the drawer of charts (png.js, in Node or in the browser)
export async function renderEmail(content, { subject, preheader, png, attachments = [] } = {}) {
  const { lang, locale } = content;
  const images = [];
  const problems = [];

  const kpis = (items, width) => {
    // As many cards per row as fit (3 at most), each the same width; a last row that is short keeps that width
    const perRow = Math.min(items.length, width >= 450 ? 3 : width >= 280 ? 2 : 1) || 1;
    const rows = [];
    for (let at = 0; at < items.length; at += perRow) {
      const cells = items.slice(at, at + perRow).map((item) => {
        const color = item.tone === 'good' ? C.good : item.tone === 'bad' ? C.bad : C.muted;
        return `<td valign="top" width="${Math.floor(100 / perRow)}%" style="padding:12px 14px;border:1px solid ${C.line};background:#ffffff">`
          + `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted}">${escapeHtml(item.title)}</div>`
          + `<div style="font-family:${FONT};font-size:24px;line-height:32px;font-weight:600;color:${C.text}">${escapeHtml(item.value)}</div>`
          + (item.deltaText ? `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:${color}">${escapeHtml(item.deltaText)}${item.compareLabel ? ` <span style="color:${C.muted}">${escapeHtml(item.compareLabel)}</span>` : ''}</div>` : '')
          + (item.unavailable ? `<div style="font-family:${FONT};font-size:13px;color:${C.bad}">${escapeHtml(item.unavailable)}</div>` : '')
          + '</td>';
      });
      while (cells.length < perRow) {
        cells.push(`<td width="${Math.floor(100 / perRow)}%">&nbsp;</td>`);
      }
      rows.push(`<tr>${cells.join('<td width="8" style="width:8px">&nbsp;</td>')}</tr>`);
    }
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 16px">${rows.join('<tr><td height="8" style="height:8px;line-height:8px;font-size:0">&nbsp;</td></tr>')}</table>`;
  };

  const table = (block) => {
    const head = block.columns.map((column) => `<th scope="col" align="${column.numeric ? 'right' : 'left'}" style="padding:6px 8px;border-bottom:2px solid ${C.line};font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted};font-weight:600">${escapeHtml(column.label)}</th>`).join('');
    const line = (row, total = false) => `<tr>${block.columns.map((column, index) => {
      let text = escapeHtml(cellText(row[column.key], column.format, locale));
      const href = index === 0 && row.__link ? safeUrl(row.__link) : null;
      if (href) {
        text = `<a href="${escapeHtml(href)}" style="color:${C.accent}">${text}</a>`;
      }
      return `<td align="${column.numeric ? 'right' : 'left'}" style="padding:6px 8px;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:20px;color:${C.text}${total ? ';font-weight:600' : ''}${column.numeric ? ';white-space:nowrap' : ''}">${text}</td>`;
    }).join('')}</tr>`;
    return (block.title ? `<p style="${P};font-weight:600">${escapeHtml(block.title)}</p>` : '')
      + `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 8px"><thead><tr>${head}</tr></thead><tbody>${block.rows.map((row) => line(row)).join('')}${block.total ? line(block.total, true) : ''}</tbody></table>`
      + (block.note ? `<p style="${P};font-size:13px;color:${C.muted}">${escapeHtml(block.note)}</p>` : '<div style="height:8px"></div>');
  };

  const chart = async (block, width) => {
    const drawn = await png(block, Math.round(width * 2));
    const index = images.length + 1;
    const image = { contentId: cidOf(index), filename: `chart-${index}.png`, bytes: drawn.bytes, alt: drawn.alt || block.alt, width: drawn.width, height: drawn.height };
    images.push(image);
    const shown = Math.round((drawn.height / drawn.width) * width);
    return (block.title ? `<p style="${P};font-weight:600;margin-bottom:4px">${escapeHtml(block.title)}</p>` : '')
      + `<img src="cid:${image.contentId}" width="${width}" height="${shown}" alt="${escapeHtml(image.alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;margin:0 0 16px">`;
  };

  const blocksHtml = async (blocks, width) => {
    const out = [];
    for (const block of blocks) {
      if (block.type === 'heading') {
        const size = block.level <= 2 ? 19 : 16;
        const level = Math.min(6, block.level);
        out.push(`<h${level} style="margin:20px 0 10px;font-family:${FONT};font-size:${size}px;line-height:${size + 7}px;font-weight:600;color:${C.text}">${escapeHtml(block.text)}</h${level}>`);
      }
      else if (block.type === 'paragraph') {
        out.push(`<p style="${P}">${inline(block.parts)}</p>`);
      }
      else if (block.type === 'list') {
        const list = (one, margin) => {
          const tag = one.ordered ? 'ol' : 'ul';
          const start = one.ordered && (one.start ?? 1) !== 1 ? ` start="${Number(one.start)}"` : '';
          return `<${tag}${start} style="margin:${margin};padding-left:22px;font-family:${FONT};font-size:15px;line-height:22px;color:${C.text}">${one.items.map((item, index) => `<li>${inline(item)}${one.sub?.[index] ? list(one.sub[index], '4px 0 0') : ''}</li>`).join('')}</${tag}>`;
        };
        out.push(list(block, '0 0 12px'));
      }
      else if (block.type === 'quote') {
        out.push(`<blockquote style="margin:0 0 12px;padding:0 0 0 14px;border-left:3px solid ${C.line};color:${C.muted}">${await blocksHtml(block.blocks, width - 17)}</blockquote>`);
      }
      else if (block.type === 'kpis') {
        out.push(kpis(block.items, width));
      }
      else if (block.type === 'chart') {
        out.push(await chart(block, width));
      }
      else if (block.type === 'table') {
        out.push(table(block));
      }
      else if (block.type === 'tabs') {
        for (const section of block.sections) {
          if (section.title) {
            out.push(`<h2 style="margin:24px 0 10px;font-family:${FONT};font-size:19px;line-height:26px;font-weight:600;color:${C.text}">${escapeHtml(section.title)}</h2>`);
          }
          out.push(await blocksHtml(section.blocks, width));
        }
      }
      else if (block.type === 'row') {
        const cells = block.blocks.slice(0, 3);
        const gap = 12;
        const cellWidth = Math.floor((width - gap * (cells.length - 1)) / cells.length);
        const html = [];
        for (const inner of cells) {
          html.push(`<td valign="top" width="${cellWidth}" style="width:${cellWidth}px">${await blocksHtml([inner], cellWidth)}</td>`);
        }
        out.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${html.join(`<td width="${gap}" style="width:${gap}px">&nbsp;</td>`)}</tr></table>`);
        if (block.blocks.length > 3) {
          out.push(await blocksHtml(block.blocks.slice(3), width));
        }
      }
      else if (block.type === 'unavailable') {
        out.push(`<p style="${P};color:${C.bad}">${escapeHtml(`${block.title ? `${block.title}: ` : ''}${block.message}`)}</p>`);
      }
      else if (block.type === 'divider') {
        out.push(`<hr style="border:0;border-top:1px solid ${C.line};margin:16px 0">`);
      }
    }
    return out.join('\n');
  };

  const inner = WIDTH - PAD * 2;
  const body = await blocksHtml(content.blocks, inner);
  const link = safeUrl(content.link);
  const button = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 8px"><tr><td bgcolor="${C.accent}" style="border-radius:4px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${escapeHtml(msg('output.open', {}, lang))}</a></td></tr></table>`
    : '';
  const subjectText = subject || content.title;
  const pre = preheader ?? content.selectionText;
  const html = [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtml(lang)}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only">',
    `<title>${escapeHtml(subjectText)}</title></head>`,
    `<body style="margin:0;padding:0;background:${C.page}">`,
    pre ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(pre)}</div>` : '',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}"><tr><td align="center" style="padding:24px 8px">`,
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${WIDTH}px;background:#ffffff;border:1px solid ${C.line}"><tr><td style="padding:${PAD}px">`,
    content.note ? `<p style="${P};margin-bottom:12px;font-size:13px;color:${C.muted}">${escapeHtml(content.note)}</p>` : '',
    `<h1 style="margin:0 0 6px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:600;color:${C.text}">${escapeHtml(content.title)}</h1>`,
    content.selectionText ? `<p style="${P};margin-bottom:2px;font-size:14px;color:${C.muted}">${escapeHtml(content.selectionText)}</p>` : '',
    content.dataAt ? `<p style="${P};font-size:13px;color:${C.muted}">${escapeHtml(content.dataAt)}</p>` : '',
    body,
    button,
    '</td></tr></table>',
    '</td></tr></table>',
    '</body></html>',
  ].filter(Boolean).join('\n');

  const size = new TextEncoder().encode(html).length;
  if (size > LIMITS.emailHtml) {
    problems.push({ level: 'error', code: 'output-limit', message: `The email HTML weighs ${(size / 1024).toFixed(1)} KB, for ${LIMITS.emailHtml / 1024} KB at most (Gmail clips longer mails): take components out of include, or lower max-rows.` });
  }
  else if (size > LIMITS.emailHtmlWarning) {
    problems.push({ level: 'warning', code: 'output-limit', message: `The email HTML weighs ${(size / 1024).toFixed(1)} KB: Gmail clips mails above about 100 KB.` });
  }
  const attached = attachments.reduce((sum, file) => sum + file.bytes.length, 0) + images.reduce((sum, image) => sum + image.bytes.length, 0);
  if (attached > LIMITS.attachments) {
    problems.push({ level: 'error', code: 'output-limit', message: `The attachments and images of the email weigh ${(attached / 1048576).toFixed(1)} MB, for ${LIMITS.attachments / 1048576} MB at most.` });
  }
  return { subject: subjectText, preheader: pre || '', html, text: plainText(content), images, attachments, size, problems };
}
