// src/validate.js: the scanner, then one test per code with the smallest HTML that triggers it, then the command.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanHtml, validateDashboard } from '../src/validate.js';

const DICTIONARY = { measures: ['revenue', 'orders'], dimensions: ['region', 'channel'], attributes: ['city'] };
const TABLES = { sales: ['date', 'region', 'revenue'] };

const codes = (html, options) => validateDashboard(html, options).errors.map((error) => error.code);
const warningCodes = (html, options) => validateDashboard(html, options).warnings.map((warning) => warning.code);
const only = (html, options) => {
  const { errors } = validateDashboard(html, options);
  assert.equal(errors.length, 1, JSON.stringify(errors));
  return errors[0];
};


// --- The scanner ---

test('scanHtml reads the four ways to write an attribute', () => {
  const [tag] = scanHtml(`<bar-chart measure="revenue" by='region' limit=10 stacked></bar-chart>`);
  assert.deepEqual(tag.attributes.map(({ name, value }) => [name, value]), [['measure', 'revenue'], ['by', 'region'], ['limit', '10'], ['stacked', null]]);
  assert.equal(tag.selfClosed, false);
});

test('scanHtml keeps the offset of tags and attributes, opening and closing', () => {
  assert.deepEqual(scanHtml('<p>\n<bar-chart measure="revenue"></bar-chart>'), [
    { type: 'open', name: 'bar-chart', offset: 4, selfClosed: false, attributes: [{ name: 'measure', value: 'revenue', offset: 15 }] },
    { type: 'close', name: 'bar-chart', offset: 33 },
  ]);
});

test('scanHtml skips comments and the content of <script> and <style>', () => {
  const html = `
    <!-- <bar-chart measure="a"></bar-chart> -->
    <script>const html = '<line-chart measure="b"></line-chart>'; if (1 < 2) {}</script>
    <style>pie-chart > div { color: red }</style>
    <score-card measure="c"></score-card>`;
  assert.deepEqual(scanHtml(html).map((tag) => `${tag.type} ${tag.name}`), ['open script', 'close script', 'open score-card', 'close score-card']);
});

test('scanHtml takes a ">" inside a quoted value as part of the value', () => {
  const [tag, closing] = scanHtml(`<score-card table="sales" measure="sum(case when revenue > 10 then 1 end)" title='a > b'></score-card>`);
  assert.equal(tag.attributes[1].value, 'sum(case when revenue > 10 then 1 end)');
  assert.equal(tag.attributes[2].value, 'a > b');
  assert.equal(closing.type, 'close');
});

test('scanHtml lowers the case of tag and attribute names', () => {
  const [tag, closing] = scanHtml('<BAR-CHART Measure="Revenue"></Bar-Chart>');
  assert.equal(tag.name, 'bar-chart');
  assert.deepEqual(tag.attributes.map(({ name, value }) => [name, value]), [['measure', 'Revenue']]);
  assert.equal(closing.name, 'bar-chart');
});

test('scanHtml sees a self-closed tag, a tag on several lines and resources', () => {
  const tags = scanHtml('<bar-chart\n  measure="revenue"\n/>\n<img src="a.png"><a href="b">x</a> 1 < 2 <link rel="stylesheet" href=c.css>');
  assert.deepEqual(tags.map((tag) => [tag.name, tag.selfClosed]), [['bar-chart', true], ['img', false], ['link', false]]);
  assert.equal(tags[2].attributes[1].value, 'c.css');
});

test('scanHtml skips the content of the tags named in rawText', () => {
  const html = '<source-view name="v">select * from t where a<b-c and d > 1</source-view><bi-value measure="x"></bi-value>';
  assert.deepEqual(scanHtml(html, { rawText: ['source-view'] }).map((tag) => `${tag.type} ${tag.name}`), ['open source-view', 'close source-view', 'open bi-value', 'close bi-value']);
});


test('scanHtml decodes the character references of a value, as a browser does', () => {
  const [tag] = scanHtml(`<score-card measure="sum(case when a &gt; 1 &amp;&amp; b &lt; 2 then 1 end)" title="&quot;A&quot; &#39;B&#x27; &unknown; &amp;gt;"></score-card>`);
  assert.equal(tag.attributes[0].value, 'sum(case when a > 1 && b < 2 then 1 end)');
  assert.equal(tag.attributes[1].value, `"A" 'B' &unknown; &gt;`);
  // What the components receive is what is checked: no false error on valid HTML
  assert.deepEqual(codes('<score-card table="sales" measure="sum(case when revenue &gt; 10 then 1 end)"></score-card>', { tables: TABLES }), []);
  assert.deepEqual(codes('<source-api url="/api" body="{&quot;tenant&quot;: 1}"></source-api>'), []);
});

test('scanHtml ends the comments "<!-->" and "<!--->" where a browser does', () => {
  for (const comment of ['<!-->', '<!--->', '<!---->', '<!-- a -->']) {
    assert.deepEqual(scanHtml(`${comment}<x-y></x-y><!-- b -->`).map((tag) => `${tag.type} ${tag.name}`), ['open x-y', 'close x-y'], comment);
  }
  assert.deepEqual(scanHtml('<!-- <x-y></x-y> never closed'), []);
});

test('scanHtml does not take the hyphenated names of SVG and MathML for custom elements', () => {
  assert.deepEqual(codes('<svg><font-face></font-face><missing-glyph></missing-glyph></svg><math><annotation-xml></annotation-xml></math><score-card measure="a"></score-card>'), []);
});

test('scanHtml stays linear on hostile input', () => {
  const size = 1 << 20;
  const hostile = [
    '<'.repeat(size),
    '<a '.repeat(size / 4),
    '<!--'.repeat(size / 4),
    '<script>'.repeat(size / 8),
    `<style>${'</stylex'.repeat(size / 8)}`,
    `<bar-chart ${'a="x '.repeat(size / 8)}`,
    `<bar-chart x="${"<bar-chart y='z ".repeat(size / 16)}`,
    `<a-${'b'.repeat(size)}>`,
    `<bar-chart ${'b'.repeat(size)}></bar-chart>`,
    '<source-view name=a>'.repeat(size / 32),
  ];
  const start = performance.now();
  for (const html of hostile) {
    validateDashboard(html);
  }
  // About 0.5 s in all when linear; a quadratic scan of one of them alone takes minutes
  assert.ok(performance.now() - start < 20000, `${Math.round(performance.now() - start)} ms`);
});

test('the names every object has are not attributes, tags or tables', () => {
  const own = validateDashboard('<bar-chart measure="a" constructor="1" __proto__="2"></bar-chart>');
  assert.deepEqual([own.errors, own.warnings], [[], []]);  // accepted like any attribute, and taken for no other
  assert.match(only('<bar-chart table="constructor" measure="sum(revenue)"></bar-chart>', { tables: TABLES }).message, /^Unknown table: constructor\. The tables are: sales\.$/);
  assert.deepEqual(scanHtml('<constructor src="a">'), []);
});

test('line numbers: a tag on several lines, Windows line ends, the last line', () => {
  const { errors, warnings } = validateDashboard('<p>\r\n</p>\r\n<bar-chart\r\n  measure="a"\r\n  group-by="b"></bar-chart>\n\n<x-y></x-y>');
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings.map((warning) => [warning.code, warning.line]), [['unknown-attribute', 5], ['unknown-tag', 7]]);
});

test('title, and what the tables of a static page inherit from <data-table>, are attributes of the components that read them', () => {
  assert.deepEqual(codes('<bar-chart-grid table="orders" measure="count(*)" title="Orders"></bar-chart-grid><tables-list title="Tables" max-height="300px"></tables-list><table-columns table="orders" title="Columns" max-height="300px" format="rows:int"></table-columns>'), []);
});

test('a dictionary or tables of another shape are refused, not ignored', () => {
  const html = '<bar-chart measure="nope"></bar-chart>';
  for (const dictionary of [['revenue'], 'revenue', {}, { metrics: ['revenue'] }, { measures: 'revenue' }]) {
    assert.throws(() => validateDashboard(html, { dictionary }), /dictionary is \{ measures, dimensions, attributes \}/, JSON.stringify(dictionary));
  }
  for (const tables of [['sales'], 'sales', { sales: 'date' }, { sales: null }]) {
    assert.throws(() => validateDashboard(html, { tables }), /tables is \{ table: \[columns\] \}/, JSON.stringify(tables));
  }
  assert.deepEqual(codes(html, { dictionary: { measures: ['revenue'] }, tables: {} }), ['unknown-measure']);
  assert.deepEqual(codes(html, { dictionary: null, tables: null }), []);
});

// --- Errors ---

test('a valid dashboard', () => {
  const html = `
    <period-filter presets="all,30d" default="30d"></period-filter>
    <value-filter dimension="channel" type="segmented" class="mb-2" data-test="x" aria-label="Channel"></value-filter>
    <option-filter option="period_comparison_method" type="segmented" choices="year:vs last year, previous:vs previous period"></option-filter>
    <score-card measure="revenue" compare="year" param-scope="like_for_like" sparkline target="1000:Budget"></score-card>
    <line-chart measure="revenue" time compare reference="100:Target"></line-chart>
    <bar-chart measure="revenue" by="region" breakdown-by="channel" stacked sort-by="revenue desc" limit="10" id="chart" style="height: 10rem"></bar-chart>
    <data-table by="region, channel" attributes="city" measure="revenue, orders" sort-by="orders" format="eur, orders:int:bar"></data-table>`;
  assert.deepEqual(validateDashboard(html, { setup: 'sandbox', dictionary: DICTIONARY }), { ok: true, errors: [], warnings: [] });
});

test('the always accepted attributes are those the components ignore', () => {
  const source = readFileSync(new URL('../src/components/render_guard.js', import.meta.url), 'utf8');
  assert.ok(source.includes('const IGNORED_ATTRIBUTES = /^(data-|aria-)|^(class|style|id|hidden|slot|role|tabindex)$/;'), 'IGNORED_ATTRIBUTES changed: align ALWAYS_ACCEPTED in src/validate.js');
  for (const attribute of ['class', 'style', 'id', 'hidden', 'slot', 'role', 'tabindex', 'data-x', 'aria-label', 'param-scope']) {
    assert.deepEqual(codes(`<score-card measure="revenue" ${attribute}="1"></score-card>`), [], attribute);
  }
});

// A warning, not an error: a page may define its own custom elements
const onlyWarning = (html, options) => {
  const { ok, errors, warnings } = validateDashboard(html, options);
  assert.equal(ok, true, JSON.stringify(errors));
  assert.equal(warnings.length, 1, JSON.stringify(warnings));
  return warnings[0];
};

test('unknown-tag: a custom element of the page is accepted, with a warning that names the closest component', () => {
  const close = onlyWarning('<p>\n\n<bar-chrat measure="revenue"></bar-chrat>');
  assert.deepEqual({ ...close, message: undefined }, { code: 'unknown-tag', line: 3, tag: 'bar-chrat', message: undefined });
  assert.match(close.message, /If you meant a component: <bar-chart>\./);
  const far = onlyWarning('<gantt-view measure="revenue"></gantt-view>');
  assert.equal(far.code, 'unknown-tag');
  assert.match(far.message, /The components are: <bar-chart>, <line-chart>/);
});

test('subtotals-one-dimension: subtotals need two dimensions in by', () => {
  const warning = onlyWarning('<data-table table="sales" by="region"\n  measure="sum(revenue)" subtotals></data-table>');
  assert.deepEqual([warning.code, warning.line, warning.attribute], ['subtotals-one-dimension', 2, 'subtotals']);
  assert.deepEqual(warningCodes('<data-table table="sales" by="region, date" measure="sum(revenue)" subtotals></data-table>'), []);
  assert.deepEqual(warningCodes('<data-table table="sales" by="region" measure="sum(revenue)" subtotals="false"></data-table>'), []);
});

test('self-closed-tag', () => {
  const error = only('<bar-chart measure="revenue" />\n<p>after</p>');
  assert.equal(error.code, 'self-closed-tag');
  assert.equal(error.line, 1);
  assert.match(error.message, /Write <bar-chart \.\.\.><\/bar-chart>/);
});

test('unclosed-tag: each opening tag needs its closing tag', () => {
  const error = only('<score-card measure="revenue"></score-card>\n<score-card measure="orders">\n<bar-chart measure="revenue"></bar-chart>');
  assert.deepEqual([error.code, error.line, error.tag], ['unclosed-tag', 2, 'score-card']);
  assert.match(error.message, /Add <\/score-card>/);
  assert.deepEqual(codes('<div><bar-chart measure="revenue"><span>fallback</span></bar-chart></div>'), []);
});

test('any attribute is accepted; one that looks like an attribute of the component is a warning', () => {
  // Attributes of the page or of another library: nothing to say
  const page = validateDashboard('<bar-chart measure="revenue" onclick="go()" x-data="{}" hx-get="/a" draggable="true"></bar-chart>');
  assert.deepEqual([page.ok, page.errors, page.warnings], [true, [], []]);
  const { ok, warnings } = validateDashboard('<p></p>\n<bar-chart measure="revenue"\n  group-by="region"></bar-chart>');
  assert.equal(ok, true);
  assert.deepEqual(warnings, [{
    code: 'unknown-attribute',
    line: 3,
    tag: 'bar-chart',
    attribute: 'group-by',
    message: '<bar-chart> has no "group-by" attribute: it is ignored. Did you mean "by"?',
  }]);
  assert.match(onlyWarning('<line-chart measure="revenue" tim="month"></line-chart>').message, /Did you mean "time"\?/);
  assert.match(onlyWarning('<bar-chart measure="revenue" color="red"></bar-chart>').message, /Did you mean "colors"\?/);
});

test('missing-attribute: a needed attribute written under another name is still missing, and the message says so', () => {
  const { errors, warnings } = validateDashboard('<bar-chart metric="revenue" by="region"></bar-chart>');
  assert.deepEqual(errors.map((error) => [error.code, error.attribute]), [['missing-attribute', 'measure']]);
  assert.match(errors[0].message, /needs a "measure" attribute\. "metric" is not "measure"\./);
  assert.deepEqual(warnings.map((warning) => [warning.code, warning.attribute]), [['unknown-attribute', 'metric']]);
});

test('invalid-value: enum, integer, json', () => {
  const error = only('<line-chart measure="revenue" time="monthly"></line-chart>');
  assert.deepEqual([error.code, error.attribute], ['invalid-value', 'time']);
  assert.match(error.message, /The values are: day, week, month, quarter, year\./);
  assert.match(only('<line-chart measure="revenue" time="mont"></line-chart>').message, /Did you mean "month"\?/);
  // compare also takes the name of a comparison of the engine (yoy_364): not a sentence
  assert.deepEqual(codes('<line-chart measure="revenue" compare="yoy_364"></line-chart>'), []);
  assert.match(only('<line-chart measure="revenue" compare="last year"></line-chart>').message, /The values are: year, month, previous\./);
  // A list of values: each is checked
  assert.deepEqual(codes('<bar-chart-grid measure="orders" by="region" time="week, month"></bar-chart-grid>'), []);
  assert.match(only('<bar-chart-grid measure="orders" by="region" time="week, date"></bar-chart-grid>').message, /time="week, date" is not a value of "time"/);
  assert.equal(only('<bar-chart measure="revenue" by="region" limit="ten"></bar-chart>').code, 'invalid-value');
  assert.equal(only('<bar-chart measure="revenue" by="region" limit></bar-chart>').code, 'invalid-value');
  assert.equal(only(`<source-api url="/api" body="{profile: 1}"></source-api>`).code, 'invalid-value');
  assert.deepEqual(codes(`<source-api url="/api" body='{"profile": 1}' credentials="include"></source-api>`), []);
});

test('invalid-value: variation is ratio or absolute, on a key figure, a value and a table', () => {
  for (const tag of ['score-card', 'bi-value', 'data-table']) {
    assert.deepEqual(codes(`<${tag} measure="placement_rate" compare="year" variation="absolute"></${tag}>`), [], tag);
    assert.deepEqual(codes(`<${tag} measure="revenue" compare="year" variation="ratio"></${tag}>`), [], tag);
    const error = only(`<${tag} measure="placement_rate" compare="year" variation="points"></${tag}>`);
    assert.deepEqual([error.code, error.attribute, error.message], ['invalid-value', 'variation', 'variation is ratio or absolute, not "points"'], tag);
  }
});

test('invalid-value: the settings of a chart, with the message of the chart', () => {
  assert.deepEqual(codes('<line-chart measure="revenue, rate" time="month" format="rate:right" axis="0..150000, right 0..1" labels="last"></line-chart>'), []);
  assert.deepEqual(codes('<bar-chart measure="revenue" by="store" axis="log" horizontal labels></bar-chart>'), []);
  const axis = only('<bar-chart measure="revenue" by="store"\n  axis="zero..10"></bar-chart>');
  assert.deepEqual([axis.code, axis.attribute, axis.line], ['invalid-value', 'axis', 2]);
  assert.match(axis.message, /axis="zero\.\.10": "zero" is not a number/);
  const colors = only('<pie-chart measure="revenue" by="channel" colors="Web:url(x)"></pie-chart>');
  assert.deepEqual([colors.code, colors.attribute], ['invalid-value', 'colors']);
  assert.match(colors.message, /"url\(x\)" is not a color/);
  assert.deepEqual(codes('<pie-chart measure="revenue" by="channel" colors="Web:#2563eb, Store:var(--bic-success)" labels></pie-chart>'), []);
  assert.deepEqual(codes('<line-chart measure="revenue" time="month" reference="80000..100000:Target zone" annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch"></line-chart>'), []);
  assert.match(only('<line-chart measure="revenue" time="month" reference="100000..80000"></line-chart>').message, /ranges from low to high/);
  assert.match(only('<line-chart measure="revenue" time="month" reference="Target"></line-chart>').message, /reference takes numbers/);
  const annotations = only('<line-chart measure="revenue" time="month" annotations=":Launch"></line-chart>');
  assert.deepEqual([annotations.code, annotations.attribute], ['invalid-value', 'annotations']);
  const labels = only('<bar-chart measure="revenue" by="store" labels="all"></bar-chart>');
  assert.deepEqual([labels.code, labels.attribute], ['invalid-value', 'labels']);
  assert.match(labels.message, /The values are: last, total\./);
});

test('invalid-value: format takes a currency, short or with currency:, and reports a code that is not one', () => {
  for (const html of [
    '<bar-chart measure="revenue" by="region" format="usd"></bar-chart>',
    '<bar-chart measure="revenue" by="region" format="currency:USD"></bar-chart>',
    '<data-table by="region" measure="revenue, orders" format="revenue:currency:gbp:bar, orders:int"></data-table>',
    '<data-table by="region" measure="revenue" format="revenue:JPY:delta"></data-table>',
    '<score-card measure="revenue" format="chf:bad<0"></score-card>',
    '<score-card measure="revenue" format="currency:EUR"></score-card>',
  ]) {
    assert.deepEqual(codes(html, { dictionary: DICTIONARY }), [], html);
  }
  const unknown = '"XYZ" is not a currency code of ISO 4217 (USD, EUR, GBP, JPY...)';
  assert.equal(only('<bar-chart measure="revenue" by="region" format="currency:XYZ"></bar-chart>').message, `"currency:XYZ" in format: ${unknown}.`);
  assert.equal(only('<data-table by="region" measure="revenue" format="revenue:currency:XYZ"></data-table>').message, `"currency:XYZ" in format: ${unknown}.`);
  assert.equal(only('<score-card measure="revenue" format="currency:XYZ"></score-card>').message, `"currency:XYZ" in format: ${unknown}.`);
  assert.equal(only('<data-table by="region" measure="revenue" format="revenue:currency"></data-table>').message, '"currency" in format: currency needs its code: currency:USD.');
  assert.match(only('<bar-chart measure="revenue" by="region" format="usx"></bar-chart>').message, /"usx" is not a format of format on <bar-chart>\. .*a currency \(usd, gbp, currency:USD\)/);
});

test('invalid-value: format, the number format and how the tag draws it', () => {
  const ok = '<data-table by="region" measure="revenue, orders" format="revenue:eur:bar, orders:heatmap"></data-table>';
  assert.deepEqual(codes(ok), []);
  assert.match(only('<data-table by="region" measure="revenue" format="Revenue:eur:bars"></data-table>').message, /Did you mean "bar"\?/);
  assert.match(only('<data-table by="region" measure="revenue" format="Revenue:bar:heatmap"></data-table>').message, /two cell formats/);
  assert.match(only('<data-table by="region" measure="revenue" format="Revenue:bar:bar"></data-table>').message, /"bar" twice/);
  assert.match(only('<data-table by="region" measure="revenue" format="euro"></data-table>').message, /"euro" is not a format of format on <data-table>\. Did you mean "eur"\?/);
  // On a chart: line and right; a table does not draw them, a chart does not draw cells
  assert.deepEqual(codes('<bar-chart measure="revenue, margin_rate" by="region" format="eur, margin_rate:pct:line:right"></bar-chart>'), []);
  assert.match(only('<data-table by="region" measure="revenue" format="revenue:eur:line"></data-table>').message, /"line" in format: <data-table> does not draw it/);
  assert.match(only('<bar-chart measure="revenue" by="region" format="revenue:bar"></bar-chart>').message, /"bar" in format: <bar-chart> does not draw it/);
  assert.match(only('<pie-chart measure="revenue" by="region" format="revenue:eur:right"></pie-chart>').message, /<pie-chart> does not draw it/);
  // An SQL expression: name the measure with as, a cast would be read as a separator
  assert.match(only('<bar-chart table="sales" measure="sum(revenue)::int" by="region" format="sum(revenue)::int:eur"></bar-chart>').message, /name the measure with as/);
  // Key figures take one format, which may be a spreadsheet pattern
  assert.deepEqual(codes('<score-card measure="revenue" format="#,##0.0,&quot;k&quot;"></score-card>'), []);
});

test('invalid-value: rules, widths and sparkline in format', () => {
  const ok = '<data-table by="region" measure="revenue, margin_rate" sparkline="week" format="region:14em, revenue:eur:bar:sparkline, margin_rate:pct:bad<0.1:warn<=0.2:good>=0.3"></data-table>';
  assert.deepEqual(codes(ok), []);
  assert.deepEqual(codes('<data-table by="region" measure="revenue" format="revenue:sparkline, region:25%:bad=0"></data-table>'), []);
  // A rule: a level, an operator, a number
  assert.match(only('<data-table by="region" measure="revenue" format="revenue:bad<ten"></data-table>').message, /"bad<ten" in format: a rule compares with a number/);
  assert.match(only('<data-table by="region" measure="revenue" format="revenue:eur:great>1"></data-table>').message, /"great" is not a level\. .*good, bad or warn/);
  assert.match(only('<data-table by="region" measure="revenue" format="revenue:god>1"></data-table>').message, /Did you mean "good"\?/);
  // A width: a number and a unit
  assert.match(only('<data-table by="region" measure="revenue" format="region:14pt"></data-table>').message, /"14pt" in format: a width is a number with em, rem, ch, px, %/);
  // sparkline goes with another cell format, which stays one per column
  assert.match(only('<data-table by="region" measure="revenue" format="revenue:bar:delta:sparkline"></data-table>').message, /two cell formats/);
  assert.match(only('<data-table by="region" measure="revenue" sparkline="monthly" format="revenue:sparkline"></data-table>').message, /Did you mean "month"\?/);
  // Charts take neither rules nor widths nor sparklines
  assert.match(only('<bar-chart measure="revenue" by="region" format="revenue:eur:bad<0"></bar-chart>').message, /rules and widths are for tables and key figures/);
  assert.match(only('<bar-chart measure="revenue" by="region" format="revenue:sparkline"></bar-chart>').message, /<bar-chart> does not draw it/);
  // Key figures: rules after the format, a pattern with a colon stays whole
  for (const format of ['pct:bad<0.1:good>=0.3', 'h:mm', '[h]:mm:warn>8', 'bad<0']) {
    assert.deepEqual(codes(`<score-card measure="revenue" format="${format}"></score-card>`), [], format);
  }
  assert.match(only('<score-card measure="revenue" format="pct:bad<ten"></score-card>').message, /"bad<ten" in format: a rule compares with a number/);
  assert.match(only('<bi-value measure="revenue" format="pct:fine>1"></bi-value>').message, /"fine" is not a level/);
});

test('invalid-value: link, an http or https address with columns of the table', () => {
  assert.deepEqual(codes('<data-table by="region" attributes="city" measure="revenue" link="https://shop.example.com/{region}?city={city}&amp;r={Revenue}"></data-table>'), []);
  assert.deepEqual(codes('<data-table table="sales" by="region" measure="sum(revenue) as Revenue" link="/regions/{region}/{revenue}"></data-table>'), []);
  for (const link of ['javascript:alert({region})', 'JavaScript:x{region}', 'data:text/html,{region}', '//evil.com/{region}', 'ftp://x/{region}']) {
    assert.match(only(`<data-table by="region" measure="revenue" link="${link}"></data-table>`).message, /a link is an http or https address/, link);
  }
  assert.match(only('<data-table by="region" measure="revenue" link="https://shop.example.com/{store}"></data-table>').message, /\{store\} in link is not a column of the table\. The columns are: region, revenue\./);
  assert.match(only('<data-table by="region" measure="revenue" link="https://shop.example.com/"></data-table>').message, /names no column/);
});

test('removed in 1.8.0: "auto" for time, compare and sparkline, which is the attribute alone', () => {
  const removed = (html) => validateDashboard(html).errors.map((error) => [error.code, error.message]);
  assert.deepEqual(removed('<line-chart measure="revenue" time="auto" compare="auto"></line-chart>'), [
    ['renamed', 'time="auto" was removed in 1.8.0: write time alone, which follows the date_granularity option of the page.'],
    ['renamed', 'compare="auto" was removed in 1.8.0: write compare alone, which follows the period_comparison_method option of the page.'],
  ]);
  assert.deepEqual(removed('<score-card measure="revenue" sparkline="auto"></score-card>'), [
    ['renamed', 'sparkline="auto" was removed in 1.8.0: write sparkline alone, which follows the date_granularity option of the page.'],
  ]);
  assert.deepEqual(removed('<line-chart measure="revenue" time compare></line-chart>'), []);
  assert.deepEqual(removed('<line-chart measure="revenue" time="constructor"></line-chart>').map(([code]) => code), ['invalid-value']);
});

test('removed in 1.8.0: hide-axis-names on a pie, which has no axis, is a warning', () => {
  const result = validateDashboard('<pie-chart measure="revenue" by="channel" hide-axis-names></pie-chart><doughnut-chart measure="revenue" by="channel" hide-axis-names></doughnut-chart>');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings.map((warning) => [warning.code, warning.message]), [
    ['ignored-attribute', '"hide-axis-names" was removed from <pie-chart> in 1.8.0: a pie has no axis, so it did nothing. Remove it.'],
    ['ignored-attribute', '"hide-axis-names" was removed from <doughnut-chart> in 1.8.0: a pie has no axis, so it did nothing. Remove it.'],
  ]);
  // On every chart since b6: a warning too, the chart just shows its axis names
  const chart = validateDashboard('<bar-chart measure="revenue" by="channel" hide-axis-names></bar-chart><heatmap-chart by="weekday, hour" measure="orders" hide-axis-names></heatmap-chart>');
  assert.deepEqual(chart.errors, []);
  assert.deepEqual(chart.warnings.map((warning) => warning.message), [
    '"hide-axis-names" was removed from <bar-chart> in 1.8.0: the chart shows the names of its axes. Remove it.',
    '"hide-axis-names" was removed from <heatmap-chart> in 1.8.0: the chart shows the names of its axes. Remove it.',
  ]);
});

test('renamed: the names 1.6.0 changed are errors, with the name to write', () => {
  const renamed = (html) => validateDashboard(html).errors.filter((error) => error.code === 'renamed').map((error) => error.message);
  assert.deepEqual(renamed('<bar-chart measures="revenue, orders" by="region" formats="revenue:eur" lines="orders" right-axis="orders"></bar-chart>'), [
    '"measures" was renamed in 1.6.0: write measure="a, b".',
    '"formats" was renamed in 1.6.0: write format="revenue:eur".',
    '"lines" was renamed in 1.6.0: write format="measure:line".',
    '"right-axis" was renamed in 1.6.0: write format="measure:right".',
  ]);
  // (a renamed measures is one error, not a second one for a missing measure)
  assert.deepEqual(codes('<bar-chart measures="revenue" by="region"></bar-chart>'), ['renamed']);
  assert.match(renamed('<line-chart measure="revenue" granularity="month"></line-chart>')[0], /write time="month"/);
  assert.match(renamed('<score-card measure="revenue" sparkline-granularity="month" target="1" target-label="Budget"></score-card>').join(' '), /write sparkline="month".*write target="1200000:Budget"/);
  assert.match(renamed('<ui-filter dimension="region"></ui-filter>')[0], /<ui-filter> was renamed in 1\.6\.0: write <value-filter dimension="\.\.\."> for a dimension, <option-filter option="\.\.\."> for an option of the page\./);
  for (const [old, current] of [['date-range-filter', 'period-filter'], ['simple-value', 'bi-value'], ['tables-list-chart', 'tables-list'], ['table-description-chart', 'table-columns']]) {
    assert.deepEqual(renamed(`<${old}></${old}>`), [`<${old}> was renamed in 1.6.0: write <${current}>.`]);
  }
  assert.match(renamed('<value-filter dimension="region" options="North, South"></value-filter>')[0], /write choices=/);
});

test('missing-attribute: the groups come from the manifest', () => {
  const error = only('<bar-chart by="region"></bar-chart>');
  assert.deepEqual([error.code, error.attribute], ['missing-attribute', 'measure']);
  assert.match(error.message, /needs a "measure" attribute/);
  assert.match(only('<score-card></score-card>').message, /needs a "measure" attribute/);
  assert.match(only('<value-filter type="select"></value-filter>').message, /needs a "dimension" attribute/);
  assert.match(only('<option-filter type="toggle"></option-filter>').message, /needs one of these attributes: option, variable/);
  assert.deepEqual(codes('<option-filter option="date_granularity" choices="week, month"></option-filter><data-table by="region"></data-table>'), []);
  // Another manifest, another rule: nothing about `measure` is written in the validator
  const manifest = { tags: { 'my-chart': { kind: 'chart', attributes: { kpi: { type: 'measure' }, 'kpi-option': { type: 'text' } }, requires: [['kpi', 'kpi-option']] } } };
  assert.deepEqual(codes('<my-chart></my-chart>', { manifest }), ['missing-attribute']);
  assert.deepEqual(codes('<my-chart kpi-option="x"></my-chart>', { manifest }), []);
  // measure-option, by-option, breakdown-by-option were removed in 1.8.0: the validator says what to write instead
  assert.deepEqual(codes('<data-table by-option="axis"></data-table>'), ['renamed', 'missing-attribute']);
  const measureOption = only('<line-chart measure-option="kpi" time="month"></line-chart>');
  assert.equal(measureOption.code, 'renamed');
  assert.match(measureOption.message, /"measure-option" was removed from <line-chart> in 1\.8\.0: write measure="\.\.\.", or set measure from a script of the page \(element\.setAttribute\('measure', value\)\)/);
  assert.match(only('<bar-chart measure="revenue" by="region" by-option="axis"></bar-chart>').message, /"by-option" was removed from <bar-chart> in 1\.8\.0: write one chart per dimension, or set by from a script of the page \(element\.setAttribute\('by', value\)\)/);
});

test('several-measures: one measure on a component that shows one', () => {
  const plural = only('<score-card measure="revenue, orders"></score-card>');
  assert.deepEqual([plural.code, plural.attribute], ['several-measures', 'measure']);
  assert.match(plural.message, /one <score-card> per measure, or a <data-table measure="\.\.\.">/);
  // The charts that draw several measures take them
  assert.deepEqual(codes('<bar-chart measure="revenue, orders" by="region"></bar-chart>'), []);
  assert.equal(only('<pie-chart measure="revenue, orders" by="region"></pie-chart>').code, 'several-measures');
  // A comma inside a call does not separate two measures
  assert.deepEqual(codes('<score-card table="sales" measure="round(sum(revenue), 2)"></score-card>'), []);
  assert.deepEqual(codes('<data-table measure="revenue, orders"></data-table>'), []);
});

test('conflicting-attributes: repeat-by takes one measure and no breakdown-by', () => {
  const both = only('<line-chart measure="revenue" time="month" breakdown-by="channel" repeat-by="region"></line-chart>');
  assert.deepEqual([both.code, both.attribute], ['conflicting-attributes', 'repeat-by']);
  assert.match(only('<bar-chart measure="revenue, orders" by="channel" repeat-by="region"></bar-chart>').message, /repeat-by takes one measure/);
  assert.deepEqual(codes('<bar-chart table="orders" measure="sum(revenue) as Revenue" by="channel" repeat-by="country" horizontal></bar-chart>'), []);
});

test('wrong-mode: attributes for SQL expressions, attributes for named measures', () => {
  const error = only('<bar-chart measure="revenue" by="region" breakdown-by="channel" breakdown-limit="3"></bar-chart>');
  assert.deepEqual([error.code, error.attribute], ['wrong-mode', 'breakdown-limit']);
  assert.match(error.message, /only works with table/);
  const semantic = only('<line-chart table="sales" measure="sum(revenue)" by="date" compare="year"></line-chart>');
  assert.deepEqual([semantic.code, semantic.attribute], ['wrong-mode', 'compare']);
  assert.deepEqual(codes('<bar-chart table="sales" measure="sum(revenue)" by="region" where="revenue > 0" date-column="date"></bar-chart>'), []);
});

test('unknown-measure and unknown-dimension: with a dictionary, without table', () => {
  const measure = only('<bar-chart measure="profit" by="region"></bar-chart>', { dictionary: DICTIONARY });
  assert.deepEqual([measure.code, measure.attribute], ['unknown-measure', 'measure']);
  assert.equal(measure.message, '"profit" is not a measure the server knows. The measures are: revenue, orders.');
  const dimension = only('<bar-chart measure="revenue" by="regions"></bar-chart>', { dictionary: DICTIONARY });
  assert.equal(dimension.code, 'unknown-dimension');
  assert.match(dimension.message, /Did you mean "region"\?/);
  assert.deepEqual(codes('<data-table by="region, country" attributes="city, manager" measure="revenue, margin" sort-by="margin desc"></data-table>', { dictionary: DICTIONARY }), ['unknown-dimension', 'unknown-dimension', 'unknown-measure', 'unknown-measure']);
  assert.deepEqual(codes('<bar-chart measure="revenue" by="region" breakdown-by="store"></bar-chart><value-filter dimension="brand"></value-filter>', { dictionary: DICTIONARY }), ['unknown-dimension', 'unknown-dimension']);
  // Skipped without a dictionary, with table, and for the lists the dictionary does not give
  assert.deepEqual(codes('<bar-chart measure="profit" by="store"></bar-chart>'), []);
  assert.deepEqual(codes('<bar-chart table="sales" measure="sum(profit)" by="store"></bar-chart>', { dictionary: DICTIONARY }), []);
  assert.deepEqual(codes('<bar-chart measure="profit" by="store"></bar-chart>', { dictionary: { measures: ['profit'] } }), []);
  // 30 names or more are not listed
  const many = { measures: Array.from({ length: 30 }, (_, index) => `measure_${index}`) };
  assert.equal(only('<score-card measure="profit"></score-card>', { dictionary: many }).message, '"profit" is not a measure the server knows.');
});

test('unknown-measure: a synonym of the dictionary suggests its name, before the closest spelling', () => {
  const dictionary = { ...DICTIONARY, synonyms: { turnover: 'revenue', sales: 'revenue', area: 'region', town: 'city', size: 'margin' } };
  assert.equal(only('<score-card measure="turnover"></score-card>', { dictionary }).message, '"turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, orders.');
  assert.match(only('<bar-chart measure="revenue" by="area"></bar-chart>', { dictionary }).message, /Did you mean "region"\?/);
  assert.match(only('<data-table by="region" attributes="town" measure="revenue"></data-table>', { dictionary }).message, /Did you mean "city"\?/);
  assert.match(only('<data-table by="region" measure="revenue" sort-by="sales"></data-table>', { dictionary }).message, /Did you mean "revenue"\?/);
  // A synonym of a name of another kind, or of no name, is not suggested
  assert.doesNotMatch(only('<bar-chart measure="area"></bar-chart>', { dictionary }).message, /Did you mean/);
  assert.doesNotMatch(only('<bar-chart measure="size"></bar-chart>', { dictionary }).message, /Did you mean/);
  assert.match(only('<bar-chart measure="revenu"></bar-chart>', { dictionary }).message, /Did you mean "revenue"\?/);
  for (const synonyms of [['turnover'], 'turnover', { turnover: ['revenue'] }]) {
    assert.throws(() => validateDashboard('<p></p>', { dictionary: { ...DICTIONARY, synonyms } }), /synonyms: \{ word: name \}/, JSON.stringify(synonyms));
  }
});

test('invalid-table-query: the checks of a Host, or the tables given', () => {
  const error = only('<p></p>\n<score-card table="sales" measure="(select count(*) from secrets)"></score-card>');
  assert.deepEqual([error.code, error.line, error.tag], ['invalid-table-query', 2, 'score-card']);
  assert.match(error.message, /Forbidden keyword "select"/);
  // A static page runs the SQL of its author as it is: nothing to refuse without `tables`
  assert.deepEqual(codes('<score-card table="sales" measure="(select count(*) from other)"></score-card>', { setup: 'page' }), []);
  assert.deepEqual(codes('<bar-chart table="sales" measure="sum(revenue)" by="region" sort-by="sum(revenue) desc"></bar-chart>', { tables: TABLES }), []);
  assert.match(only('<bar-chart table="sales" measure="sum(profit)" by="region"></bar-chart>', { tables: TABLES }).message, /Unknown column or forbidden keyword "profit".*The columns of sales are: date, region, revenue\./);
  assert.match(only('<bar-chart table="orders" measure="count(*)" by="region"></bar-chart>', { tables: TABLES, setup: 'page' }).message, /Unknown table: orders\. The tables are: sales\./);
  assert.equal(only('<value-filter table="sales" dimension="store"></value-filter>', { tables: TABLES }).code, 'invalid-table-query');
  assert.equal(only('<data-table table="sales" by="region" measure="sum(revenue), sum(cost)"></data-table>', { tables: TABLES }).code, 'invalid-table-query');
});

test('missing-date-column: a time series, a sparkline or a comparison on a table with no date column', () => {
  const source = '<source-table name="orders" url="orders.parquet"></source-table>\n';
  const chart = '<line-chart table="orders" measure="sum(revenue) as revenue" time="month"></line-chart>';
  const error = only(source + chart, { setup: 'page' });
  assert.deepEqual([error.code, error.line, error.tag, error.attribute], ['missing-date-column', 2, 'line-chart', 'time']);
  assert.match(error.message, /needs the date column of orders, and none is known: add date-column="\.\.\." on <line-chart> or on <source-table name="orders">/);
  assert.deepEqual(codes(chart + source), ['missing-date-column'], 'a <source-table> after the component');
  // Every use: time on a chart and a grid, sparkline and compare on a key figure, a sparkline column of a table
  for (const html of [
    '<line-chart table="orders" measure="count(*)" time></line-chart>',
    '<heatmap-chart table="orders" by="store" measure="count(*)" time="month"></heatmap-chart>',
    '<bar-chart-grid table="orders" measure="count(*)" by="channel" time="week, month"></bar-chart-grid>',
    '<score-card table="orders" measure="sum(revenue)" sparkline></score-card>',
    '<score-card table="orders" measure="sum(revenue)" compare="year"></score-card>',
    '<data-table table="orders" by="store" measure="sum(revenue) as revenue" format="revenue:eur:sparkline"></data-table>',
  ]) {
    assert.deepEqual(codes(source + html), ['missing-date-column'], html);
  }
  assert.match(only(source + '<score-card table="orders" measure="sum(revenue)" sparkline="week" compare="year"></score-card>').message, /^sparkline="week" and compare="year" on <score-card table="orders"> need the date column/);
  // A date column on the component, on the source or on a <source-view>
  assert.deepEqual(codes(source + chart.replace('time=', 'date-column="ordered_at" time=')), []);
  assert.deepEqual(codes(source.replace('url=', 'date-column="ordered_at" url=') + chart), []);
  assert.deepEqual(codes('<source-view name="orders" date-column="day">select 1</source-view>' + chart), []);
  assert.match(only('<source-view name="orders">select 1</source-view>' + chart).message, /on <line-chart> or on <source-view name="orders">\.$/);
  // No time series: nothing asked of the date column
  assert.deepEqual(codes(source + '<bar-chart-grid table="orders" measure="count(*)" by="channel" time=""></bar-chart-grid><score-card table="orders" measure="count(*)"></score-card><data-table table="orders" by="store" measure="count(*)" sparkline="week"></data-table>'), []);
  // The page does not declare the table: a Host, a backend or a sandbox may know its date column
  assert.deepEqual(codes(chart, { setup: 'sandbox' }), []);
  assert.deepEqual(codes('<source-api url="/api"></source-api>' + chart, { setup: 'backend' }), []);
  assert.deepEqual(codes(source + chart, { setup: 'sandbox' }), ['not-allowed-in-sandbox'], 'a <source-table> does not run in a sandbox');
});

test('dateColumns: the date column of the tables the page does not declare', () => {
  const chart = '<line-chart table="orders" measure="sum(revenue) as revenue" time="month"></line-chart>';
  assert.deepEqual(codes(chart, { setup: 'sandbox', dateColumns: { orders: 'ordered_at' } }), []);
  const error = only(chart, { setup: 'sandbox', dateColumns: { returns: 'returned_at' } });
  assert.equal(error.code, 'missing-date-column');
  assert.match(error.message, /add date-column="\.\.\." on <line-chart>, or the table to dateColumns\.$/);
  // After the <source-table> of the page, which gives none here
  assert.deepEqual(codes('<source-table name="orders" url="orders.parquet"></source-table>' + chart, { dateColumns: { orders: 'ordered_at' } }), []);
  for (const dateColumns of [['orders'], { orders: ['date'] }, 'orders=date']) {
    assert.throws(() => validateDashboard(chart, { dateColumns }), /^TypeError: dateColumns is \{ table: column \}/, JSON.stringify(dateColumns));
  }
  assert.deepEqual(codes(chart, { dateColumns: null }), []);
});

test('the date column of a source or of dateColumns is a column of the tables given', () => {
  const chart = '<line-chart table="sales" measure="sum(revenue)" time="month"></line-chart>';
  assert.deepEqual(codes(chart, { tables: TABLES, dateColumns: { sales: 'date' } }), []);
  const error = only(chart + chart, { tables: TABLES, dateColumns: { sales: 'ordered_at' } });
  assert.equal(error.code, 'invalid-table-query');
  assert.match(error.message, /^The date column of sales \(dateColumns: "ordered_at"\): Unknown column .*The columns of sales are: date, region, revenue\./);
  assert.match(only('<source-table name="sales" url="s.csv" date-column="ordered_at"></source-table>' + chart, { tables: TABLES }).message, /^The date column of sales \(date-column="ordered_at" on <source-table name="sales">\)/);
  // The date-column of the component is an expression of its query
  assert.match(only(chart.replace('time=', 'date-column="ordered_at" time='), { tables: TABLES }).message, /Unknown column or forbidden keyword "ordered_at"/);
});

test('not-allowed-in-sandbox: where and the sources', () => {
  const html = '<bar-chart table="sales" measure="sum(revenue)" by="region" where="revenue > 0"></bar-chart>';
  const error = only(html, { setup: 'sandbox' });
  assert.deepEqual([error.code, error.attribute], ['not-allowed-in-sandbox', 'where']);
  assert.deepEqual(codes(html, { setup: 'page' }), []);
  assert.deepEqual(codes(html), []);
  const sources = '<source-table name="sales" url="sales.csv"></source-table>\n<source-view name="top">select 1 where 1 < 2</source-view>\n<source-api url="/api"></source-api>\n<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>';
  assert.deepEqual(codes(sources, { setup: 'sandbox' }), ['not-allowed-in-sandbox', 'not-allowed-in-sandbox', 'not-allowed-in-sandbox', 'not-allowed-in-sandbox']);
  assert.deepEqual(codes(sources, { setup: 'backend' }), []);
});


// --- Warnings ---

test('period-ignored: a <period-filter> does not filter a table with no date column', () => {
  const page = '<period-filter></period-filter>\n<source-table name="orders" url="orders.parquet"></source-table>\n<bar-chart table="orders" measure="count(*)" by="channel"></bar-chart>';
  const { errors, warnings } = validateDashboard(page);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings.map((warning) => [warning.code, warning.line, warning.tag]), [['period-ignored', 3, 'bar-chart']]);
  assert.match(warnings[0].message, /^The period of the <period-filter> does not apply to <bar-chart table="orders">: orders has no date column, so it shows every date\./);
  assert.deepEqual(warningCodes(page.replace('url=', 'date-column="day" url=')), []);
  assert.deepEqual(warningCodes(page.replace('<period-filter></period-filter>', '')), []);
  // A filter has no date column; a table the page does not declare, without dateColumns, is not judged
  assert.deepEqual(warningCodes('<period-filter></period-filter><source-table name="orders" url="o.csv"></source-table><value-filter table="orders" dimension="channel"></value-filter>'), []);
  assert.deepEqual(warningCodes('<period-filter></period-filter><bar-chart table="orders" measure="count(*)" by="channel"></bar-chart>', { setup: 'sandbox' }), []);
  assert.deepEqual(warningCodes('<period-filter></period-filter><bar-chart table="orders" measure="count(*)" by="channel"></bar-chart>', { setup: 'sandbox', dateColumns: {} }), ['period-ignored']);
});

test('external-resource: what a sandboxed frame cannot load', () => {
  const html = `
    <script src="https://cdn.example/chart.js"></script>
    <link rel="stylesheet" href="https://cdn.example/style.css">
    <img src="logo.png">
    <iframe src="https://example.com"></iframe>
    <img src="data:image/png;base64,AAAA"><script>inline()</script><iframe></iframe>
    <score-card measure="revenue"></score-card>`;
  const result = validateDashboard(html, { setup: 'sandbox' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings.map((warning) => [warning.code, warning.line, warning.tag]), [
    ['external-resource', 2, 'script'], ['external-resource', 3, 'link'], ['external-resource', 4, 'img'], ['external-resource', 5, 'iframe'],
  ]);
  assert.deepEqual(warningCodes(html, { setup: 'page' }), []);
});

test('renamed: the names of version 1 are errors too, with the name to write', () => {
  const result = validateDashboard('<table-chart by="region" measure="revenue"></table-chart>\n<score-card value="revenue" order_by="revenue" style_value="color: red"></score-card>');
  assert.equal(result.ok, false);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.errors.map((error) => [error.code, error.line, error.attribute]), [['renamed', 1, undefined], ['renamed', 2, 'value'], ['renamed', 2, 'order_by'], ['renamed', 2, 'style_value']]);
  assert.equal(result.errors[0].message, '<table-chart> is a name of version 1, removed in 1.6.0: write <data-table>.');
  assert.equal(result.errors[1].message, '"value" is a name of version 1, removed in 1.6.0: write measure="...".');
  assert.equal(result.errors[2].message, '"order_by" is a name of version 1, removed in 1.6.0: write sort-by="revenue desc".');
  assert.equal(result.errors[3].message, '"style_value" is a name of version 1, removed in 1.6.0. Remove it.');
  for (const old of ['date-range-picker', 'generic-chart', 'unytics-app']) {
    assert.match(validateDashboard(`<${old}></${old}>`).errors[0].message, new RegExp(`^<${old}> is a name of version 1, removed in 1\\.6\\.0: write <`));
  }
  for (const old of ['breakdown_by', 'breakdown_limit', 'sort_by', 'order-by', 'sort-asc', 'sort_asc', 'date_column']) {
    assert.deepEqual(codes(`<bar-chart table="orders" measure="sum(revenue)" by="country" ${old}="x"></bar-chart>`), ['renamed'], old);
  }
  // `value` is an attribute of its own on <value-filter>
  assert.deepEqual(warningCodes('<value-filter dimension="channel" type="toggle" value="Web"></value-filter>'), []);
  assert.deepEqual(codes('<value-filter dimension="channel" type="toggle" value="Web"></value-filter>'), []);
});

test('no-component', () => {
  const result = validateDashboard('<h1>Sales</h1><p>Nothing here</p>');
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings.map(({ code, line }) => [code, line]), [['no-component', 1]]);
  // An unknown tag already has its warning: no second message about it
  assert.deepEqual(warningCodes('<gantt-view></gantt-view>'), ['unknown-tag']);
});

test('a custom element of the page: its attributes are its own, its closing is checked, the components inside are checked', () => {
  const html = '<my-widget anything="1" whatever><bar-chart measure="revenue" group-by="x"></bar-chart></my-widget>';
  assert.deepEqual(codes(html), []);
  assert.deepEqual(warningCodes(html), ['unknown-tag', 'unknown-attribute']);
  assert.deepEqual(codes('<my-widget />\n<bar-chart measure="revenue"></bar-chart>'), ['self-closed-tag']);
  assert.deepEqual(codes('<my-widget>\n<bar-chart measure="revenue"></bar-chart>'), ['unclosed-tag']);
});

test('the silent mistakes each give one error, with its line and how to fix it', () => {
  const cases = [
    ['<bar-chart measure="revenue" />', 'self-closed-tag', /Write <bar-chart \.\.\.><\/bar-chart>/],
    ['<bar-chart metric="revenue"></bar-chart>', 'missing-attribute', /"metric" is not "measure"/],
    ['<bar-chart measure="profit"></bar-chart>', 'unknown-measure', /The measures are: revenue, orders\./],
  ];
  for (const [html, code, fix] of cases) {
    const error = only(`<h1>Sales</h1>\n${html}`, { dictionary: DICTIONARY });
    assert.deepEqual([error.code, error.line], [code, 2], html);
    assert.match(error.message, fix);
  }
});

test('an unknown setup is refused', () => {
  assert.throws(() => validateDashboard('<p></p>', { setup: 'iframe' }), /Unknown setup "iframe"/);
});


// --- The command ---

const BIN = fileURLToPath(new URL('../bin/bi-components.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../docs/examples/sales-dashboard/index.html', import.meta.url));
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });

test('bi-components validate - --json: two errors, exit code 1', () => {
  const { status, stdout } = run(['validate', '-', '--json'], '<bar-chart metric="revenue"/>\n');
  const result = JSON.parse(stdout);
  assert.equal(status, 1);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((error) => error.code), ['self-closed-tag', 'missing-attribute']);
  assert.deepEqual(result.warnings.map((warning) => warning.code), ['unknown-attribute']);
});

test('bi-components validate: one line per problem, exit code 0 without error', () => {
  const wrong = run(['validate', '-'], '<p></p>\n<bar-chart metric="revenue"></bar-chart>');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stdout.split('\n')[0], /^<stdin>:2  error  missing-attribute  <bar-chart> needs a "measure" attribute\. "metric" is not "measure"\./);
  const warned = run(['validate', '-'], '<p></p>\n<bar-chart measure="revenue" group-by="region"></bar-chart>');
  assert.equal(warned.status, 0);
  assert.equal(warned.stdout.split('\n')[0], '<stdin>:2  warning  unknown-attribute  <bar-chart> has no "group-by" attribute: it is ignored. Did you mean "by"?');
  const right = run(['validate', FIXTURE, '--setup', 'page']);
  assert.equal(right.status, 0, right.stdout);
  assert.equal(run(['validate', FIXTURE, '--setup=sandbox']).status, 1, '<source-table> in a sandbox');
});

test('bi-components: exit code 2 for a wrong usage', () => {
  for (const args of [[], ['check'], ['validate'], ['validate', 'missing.html'], ['validate', '-', '--setup', 'iframe'], ['validate', '-', '--unknown'], ['validate', '-', '--dictionary'], ['validate', '-', '--tables', 'missing.json']]) {
    const { status, stderr } = run(args, '<p></p>');
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, /Usage: bi-components validate/);
  }
  assert.equal(run(['--help']).status, 0);
});

test('bi-components validate: a JSON file of another shape is a wrong usage, not a silent skip', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'bi-components-'));
  try {
    const file = (name, content) => {
      writeFileSync(path.join(folder, name), content);
      return path.join(folder, name);
    };
    const html = '<bar-chart measure="nope"></bar-chart>';
    for (const args of [['--dictionary', file('broken.json', '{"measures": [')], ['--dictionary', file('list.json', '["revenue"]')], ['--dictionary', file('keys.json', '{"metrics": ["revenue"]}')], ['--tables', file('tables.json', '{"sales": "date"}')]]) {
      const { status, stderr } = run(['validate', '-', ...args], html);
      assert.equal(status, 2, args.join(' '));
      assert.match(stderr, new RegExp(`^${args[0]}`), stderr);
    }
    const right = run(['validate', '-', '--dictionary', file('right.json', '{"measures": ["revenue"], "dimensions": []}')], html);
    assert.equal(right.status, 1);
    assert.match(right.stdout, /^<stdin>:1  error  unknown-measure  "nope" is not a measure the server knows\. The measures are: revenue\.\n1 error, 0 warnings\n$/);
  }
  finally {
    rmSync(folder, { recursive: true });
  }
});

test('bi-components validate --date-columns: table=column, or a JSON file', () => {
  const html = '<line-chart table="orders" measure="count(*)" time="month"></line-chart>';
  assert.equal(run(['validate', '-', '--setup', 'sandbox'], html).status, 0);
  assert.equal(run(['validate', '-', '--setup', 'sandbox', '--date-columns', 'orders=ordered_at,returns=day'], html).status, 0);
  const wrong = run(['validate', '-', '--setup', 'sandbox', '--date-columns=returns=day'], html);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stdout, /missing-date-column/);
  const folder = mkdtempSync(path.join(tmpdir(), 'bi-components-'));
  try {
    const file = (name, content) => {
      writeFileSync(path.join(folder, name), content);
      return path.join(folder, name);
    };
    assert.equal(run(['validate', '-', '--date-columns', file('dates.json', '{"orders": "cast(ordered_at as date)"}')], html).status, 0);
    for (const [args, message] of [
      [['--date-columns', 'orders'], /^--date-columns is table=column, separated by commas/],
      [['--date-columns', file('list.json', '["orders"]')], /^--date-columns is \{ table: column \}/],
    ]) {
      const { status, stderr } = run(['validate', '-', ...args], html);
      assert.equal(status, 2, args.join(' '));
      assert.match(stderr, message);
    }
  }
  finally {
    rmSync(folder, { recursive: true });
  }
});

test('bi-components validate --measures: the names and synonyms of a file of measures, in JSON', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'bi-components-'));
  try {
    const file = (name, content) => {
      writeFileSync(path.join(folder, name), content);
      return path.join(folder, name);
    };
    const measures = file('measures.json', JSON.stringify({ contract: 2, table: 'orders', dimensions: [{ name: 'country' }], measures: [{ name: 'revenue', sql: 'sum(revenue)', synonyms: ['turnover'] }] }));
    const wrong = run(['validate', '-', '--measures', measures], '<bar-chart measure="turnover" by="country"></bar-chart>');
    assert.equal(wrong.status, 1);
    assert.match(wrong.stdout, /unknown-measure  "turnover" is not a measure the server knows\. Did you mean "revenue"\?/);
    assert.equal(run(['validate', '-', '--measures', measures], '<bar-chart measure="revenue" by="country"></bar-chart>').status, 0);
    for (const [args, message] of [
      [['--measures', file('measures.yaml', 'version: 1')], /^--measures reads JSON\. Write it with: python -m bi_components measures/],
      [['--measures', file('dictionary.json', '{"measures": ["revenue"]}')], /^--measures is the JSON of a file of measures/],
      [['--measures', measures, '--dictionary', measures], /^--dictionary or --measures: one of the two/],
    ]) {
      const { status, stderr } = run(['validate', '-', ...args], '<p></p>');
      assert.equal(status, 2, args.join(' '));
      assert.match(stderr, message);
    }
  }
  finally {
    rmSync(folder, { recursive: true });
  }
});

test('bi-components validate -: an empty standard input is a document without component', () => {
  const { status, stdout } = run(['validate', '-', '--json'], '');
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(stdout).warnings.map((warning) => warning.code), ['no-component']);
});

test('ignored-attribute: an attribute of another type of filter is a warning; a range needs its bounds', () => {
  assert.deepEqual(warningCodes('<value-filter dimension="country" min="0" searchable></value-filter>'), ['ignored-attribute']);
  assert.deepEqual(warningCodes('<value-filter dimension="amount" type="range" choices="a, b" min="0" max="9"></value-filter>'), ['ignored-attribute']);
  assert.deepEqual(warningCodes('<option-filter option="kpi" type="toggle"></option-filter>'), []);
  assert.deepEqual(validateDashboard('<value-filter dimension="amount" type="range" min="0" max="9" step="1" format="eur" required></value-filter>').warnings, []);
  assert.deepEqual(codes('<value-filter dimension="amount" type="range" table="orders"></value-filter>'), []);
  assert.deepEqual(codes('<value-filter dimension="name" type="text" default="dup"></value-filter>'), []);
  const error = only('<value-filter dimension="amount" type="range" min="0"></value-filter>');
  assert.deepEqual([error.code, error.attribute], ['missing-attribute', 'min']);
  assert.match(error.message, /needs min and max, or table/);
});
