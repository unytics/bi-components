// The Markdown of the chat kit (src/bi-components-chat.js): its tables, as GitHub writes them. The reader of
// <bi-markdown> (src/markdown.js) reads none: there, a table stays text and the validator says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockHtml, cellsOf, textHtml } from '../src/bi-components-chat.js';
import { readMarkdown } from '../src/markdown.js';

const TABLE = '| Track | Result |\n|---|---|\n| Berlin | 1 |';
const th = (text, align = '') => `<th scope="col"${align ? ` data-align="${align}"` : ''}>${text}</th>`;
const td = (text, align = '') => `<td${align ? ` data-align="${align}"` : ''}>${text}</td>`;
const table = (head, rows) => `<div class="bic-chat-table"><table><thead><tr>${head.join('')}</tr></thead>${rows.length ? `<tbody>${rows.map((row) => `<tr>${row.join('')}</tr>`).join('')}</tbody>` : ''}</table></div>`;

test('a table: a header, the row of its alignments, the rows of its body', () => {
  assert.equal(textHtml(TABLE), table([th('Track'), th('Result')], [[td('Berlin'), td('1')]]));
  // Only a header: no body
  assert.equal(textHtml('| a | b |\n|---|---|'), table([th('a'), th('b')], []));
  // The text before it in the block is a paragraph, the block after it is read as before
  assert.equal(textHtml(`Here:\n${TABLE}\n\nBerlin leads.`), `<p>Here:</p>${table([th('Track'), th('Result')], [[td('Berlin'), td('1')]])}<p>Berlin leads.</p>`);
  // A heading or a list item ends it
  assert.equal(textHtml(`${TABLE}\n- one`), `${table([th('Track'), th('Result')], [[td('Berlin'), td('1')]])}<ul><li>one</li></ul>`);
});

test('the alignments: left, center, right, none', () => {
  assert.equal(textHtml('| a | b | c | d |\n|:---|:---:|---:|---|\n| 1 | 2 | 3 | 4 |'),
    table([th('a', 'left'), th('b', 'center'), th('c', 'right'), th('d')], [[td('1', 'left'), td('2', 'center'), td('3', 'right'), td('4')]]));
});

test('the pipes at the ends of a row are optional', () => {
  assert.equal(textHtml('a | b\n--|:-:\nx | y'), table([th('a'), th('b', 'center')], [[td('x'), td('y', 'center')]]));
  assert.equal(textHtml('| a | b\n|---|---\n x | y |'), table([th('a'), th('b')], [[td('x'), td('y')]]));
});

test('a pipe in a cell: escaped, or inside code', () => {
  assert.deepEqual(cellsOf('| a \\| b | `c|d` | ``e`|f`` | g |'), ['a | b', '`c|d`', '``e`|f``', 'g']);
  // A backtick with no closing one is text: the pipe after it separates cells
  assert.deepEqual(cellsOf('| `a | b |'), ['`a', 'b']);
  // \| inside code is a pipe too, as on GitHub
  assert.deepEqual(cellsOf('| `a\\|b` |'), ['`a|b`']);
  assert.equal(textHtml('| a | b |\n|---|---|\n| x \\| y | `p|q` |'), table([th('a'), th('b')], [[td('x | y'), td('<code>p|q</code>')]]));
  // An escaped pipe at the end of a row is in its last cell
  assert.deepEqual(cellsOf('| a | b \\|'), ['a', 'b |']);
});

test('rows with fewer cells are padded, the cells past the header are dropped', () => {
  assert.equal(textHtml('| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |'), table([th('a'), th('b')], [[td('1'), td('')], [td('1'), td('2')]]));
});

test('not a table: the row of alignments has another number of cells, or is not one', () => {
  assert.equal(textHtml('| a | b |\n|---|\n| 1 | 2 |'), '<p>| a | b |<br>|---|<br>| 1 | 2 |</p>');
  assert.equal(textHtml('| a | b |\n| x | y |'), '<p>| a | b |<br>| x | y |</p>');
  assert.equal(textHtml('| a |'), '<p>| a |</p>');
  // A list item with pipes stays a list item
  assert.equal(textHtml('- a | b\n|---|---|'), '<ul><li>a | b</li></ul><p>|---|---|</p>');
});

test('the Markdown inside cells: bold, italic, code', () => {
  assert.equal(textHtml('| **A** | *b* | `c` |\n|---|---|---|\n| x **y** | 1 | 2 |'),
    table([th('<strong>A</strong>'), th('<em>b</em>'), th('<code>c</code>')], [[td('x <strong>y</strong>'), td('1'), td('2')]]));
});

test('nothing of the text is HTML: tags, attributes and addresses in cells stay text', () => {
  const html = textHtml('| <img src=x onerror=alert(1)> | "b" |\n|---|---|\n| <script>alert(1)</script> | [x](javascript:alert(1)) |\n| `<b>` | &amp; |');
  assert.equal(html, table([th('&lt;img src=x onerror=alert(1)&gt;'), th('&quot;b&quot;')],
    [[td('&lt;script&gt;alert(1)&lt;/script&gt;'), td('[x](javascript:alert(1))')], [td('<code>&lt;b&gt;</code>'), td('&amp;amp;')]]));
  // The alignment is one of three words, whatever the row says
  assert.doesNotMatch(textHtml('| a |\n|:-:|\n| 1 |'), /data-align="(?!center")/);
});

test('a block being written: the start of a table is not shown as text until it is one', () => {
  // The header alone, then with a row of alignments not complete: held back
  assert.equal(blockHtml('Here:\n| Track | Res', { open: true }), '<p>Here:</p>');
  assert.equal(blockHtml('Here:\n| Track | Result |\n', { open: true }), '<p>Here:</p>');
  assert.equal(blockHtml('Here:\n| Track | Result |\n|:--', { open: true }), '<p>Here:</p>');
  // Complete: the table, its last row as it is written
  assert.equal(blockHtml('| Track | Result |\n|:--|--', { open: true }), table([th('Track', 'left'), th('Result')], []));
  assert.equal(blockHtml('| Track | Result |\n|---|---|\n| Ber', { open: true }), table([th('Track'), th('Result')], [[td('Ber'), td('')]]));
  // A line with a pipe followed by text is text again; once written, the block shows all of it
  assert.equal(blockHtml('| a |\nb', { open: true }), '<p>| a |<br>b</p>');
  assert.equal(blockHtml('Here:\n| Track | Result |'), '<p>Here:<br>| Track | Result |</p>');
});

test('<bi-markdown> reads no table: its reader keeps the text and notes it for the validator', () => {
  const tree = readMarkdown(TABLE);
  assert.deepEqual(tree.blocks.map((block) => block.type), ['paragraph']);
  assert.deepEqual(tree.notes, [{ code: 'markdown-table', line: 0 }]);
});
