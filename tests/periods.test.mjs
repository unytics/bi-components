import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PRESETS, PRESETS as NAMED, isPeriodDefault, isPreset, presetRange, previousRange, timeAxisLabels } from '../src/periods.js';

test('yoy: both dates one year earlier', () => {
  assert.deepEqual(previousRange(['2026-06-01', '2026-11-29'], 'yoy'), ['2025-06-01', '2025-11-29']);
  assert.deepEqual(previousRange(['2026-01-01', '2026-12-31'], 'yoy'), ['2025-01-01', '2025-12-31']);
});

test('yoy: 29 February becomes 28, and a February compares with the whole February before', () => {
  assert.deepEqual(previousRange(['2024-02-01', '2024-02-29'], 'yoy'), ['2023-02-01', '2023-02-28']);
  assert.deepEqual(previousRange(['2024-02-29', '2024-03-31'], 'yoy'), ['2023-02-28', '2023-03-31']);
  assert.deepEqual(previousRange(['2025-02-01', '2025-02-28'], 'yoy'), ['2024-02-01', '2024-02-29']);
});

test('mom: both dates one month earlier, clamped to the end of the month, and every day that moves into the period', () => {
  // The whole month before: 31 October moves onto 30 November (comparisonRange of connectors/comparisons.js)
  assert.deepEqual(previousRange(['2026-11-01', '2026-11-30'], 'mom'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(previousRange(['2026-03-01', '2026-03-31'], 'mom'), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(previousRange(['2024-03-30', '2024-03-31'], 'mom'), ['2024-02-29', '2024-02-29']);
  assert.deepEqual(previousRange(['2026-05-31', '2026-07-31'], 'mom'), ['2026-04-30', '2026-06-30']);
});

test('mom: January goes back to December of the year before', () => {
  assert.deepEqual(previousRange(['2026-01-01', '2026-01-31'], 'mom'), ['2025-12-01', '2025-12-31']);
});

test('prev_period: the same number of days, ending the day before the start', () => {
  assert.deepEqual(previousRange(['2026-11-01', '2026-11-30'], 'prev_period'), ['2026-10-02', '2026-10-31']);
  assert.deepEqual(previousRange(['2026-01-01', '2026-01-07'], 'prev_period'), ['2025-12-25', '2025-12-31']);
  // across the end of a leap February
  assert.deepEqual(previousRange(['2024-03-01', '2024-03-10'], 'prev_period'), ['2024-02-20', '2024-02-29']);
});

test('a period of one day', () => {
  assert.deepEqual(previousRange(['2026-03-01', '2026-03-01'], 'prev_period'), ['2026-02-28', '2026-02-28']);
  assert.deepEqual(previousRange(['2024-02-29', '2024-02-29'], 'yoy'), ['2023-02-28', '2023-02-28']);
  assert.deepEqual(previousRange(['2026-03-31', '2026-03-31'], 'mom'), ['2026-02-28', '2026-02-28']);
});

test('a time zone does not move the dates: days around a change of hour', () => {
  assert.deepEqual(previousRange(['2026-03-29', '2026-03-30'], 'prev_period'), ['2026-03-27', '2026-03-28']);
  assert.deepEqual(previousRange(['2026-10-25', '2026-10-26'], 'prev_period'), ['2026-10-23', '2026-10-24']);
});

test('nothing to compare with: no range, an unknown method, dates that are not days', () => {
  assert.equal(previousRange(null, 'yoy'), null);
  assert.equal(previousRange(['2026-01-01'], 'yoy'), null);
  assert.equal(previousRange(['2026-01-01', '2026-01-31'], null), null);
  assert.equal(previousRange(['2026-01-01', '2026-01-31'], 'wow'), null);
  assert.equal(previousRange(['2026-02-30', '2026-03-31'], 'yoy'), null);
  assert.equal(previousRange(['2026-1-1', '2026-01-31'], 'yoy'), null);
  assert.equal(previousRange(['2026-02-01', '2026-01-01'], 'yoy'), null);
});

// presetRange: the presets of <period-filter>, on days that move them: a Monday, the end of a long month, the first
// day of a year, a 29 February
const PRESETS = ['today', 'yesterday', '7d', 'wtd', 'last_week', 'mtd', 'last_month', 'qtd', 'last_quarter', 'ytd', 'last_year', '3m', '12m'];
const presets = (today) => Object.fromEntries(PRESETS.map((preset) => [preset, presetRange(preset, today)]));

test('presets on a Monday: the week starts that day', () => {
  assert.deepEqual(presets('2026-11-30'), {
    today: ['2026-11-30', '2026-11-30'],
    yesterday: ['2026-11-29', '2026-11-29'],
    '7d': ['2026-11-24', '2026-11-30'],
    wtd: ['2026-11-30', '2026-11-30'],
    last_week: ['2026-11-23', '2026-11-29'],
    mtd: ['2026-11-01', '2026-11-30'],
    last_month: ['2026-10-01', '2026-10-31'],
    qtd: ['2026-10-01', '2026-11-30'],
    last_quarter: ['2026-07-01', '2026-09-30'],
    ytd: ['2026-01-01', '2026-11-30'],
    last_year: ['2025-01-01', '2025-12-31'],
    '3m': ['2026-08-31', '2026-11-30'],
    '12m': ['2025-12-01', '2026-11-30'],
  });
});

test('presets on 31 March: last month is February, whole', () => {
  assert.deepEqual(presets('2026-03-31'), {
    today: ['2026-03-31', '2026-03-31'],
    yesterday: ['2026-03-30', '2026-03-30'],
    '7d': ['2026-03-25', '2026-03-31'],
    wtd: ['2026-03-30', '2026-03-31'],
    last_week: ['2026-03-23', '2026-03-29'],
    mtd: ['2026-03-01', '2026-03-31'],
    last_month: ['2026-02-01', '2026-02-28'],
    qtd: ['2026-01-01', '2026-03-31'],
    last_quarter: ['2025-10-01', '2025-12-31'],
    ytd: ['2026-01-01', '2026-03-31'],
    last_year: ['2025-01-01', '2025-12-31'],
    '3m': ['2026-01-01', '2026-03-31'],
    '12m': ['2025-04-01', '2026-03-31'],
  });
  assert.deepEqual(presetRange('last_month', '2024-03-31'), ['2024-02-01', '2024-02-29']);
});

test('presets on 1 January: the previous week, month and quarter are in the previous year', () => {
  assert.deepEqual(presets('2026-01-01'), {
    today: ['2026-01-01', '2026-01-01'],
    yesterday: ['2025-12-31', '2025-12-31'],
    '7d': ['2025-12-26', '2026-01-01'],
    wtd: ['2025-12-29', '2026-01-01'],
    last_week: ['2025-12-22', '2025-12-28'],
    mtd: ['2026-01-01', '2026-01-01'],
    last_month: ['2025-12-01', '2025-12-31'],
    qtd: ['2026-01-01', '2026-01-01'],
    last_quarter: ['2025-10-01', '2025-12-31'],
    ytd: ['2026-01-01', '2026-01-01'],
    last_year: ['2025-01-01', '2025-12-31'],
    '3m': ['2025-10-02', '2026-01-01'],
    '12m': ['2025-01-02', '2026-01-01'],
  });
});

test('presets on 29 February', () => {
  assert.deepEqual(presets('2024-02-29'), {
    today: ['2024-02-29', '2024-02-29'],
    yesterday: ['2024-02-28', '2024-02-28'],
    '7d': ['2024-02-23', '2024-02-29'],
    wtd: ['2024-02-26', '2024-02-29'],
    last_week: ['2024-02-19', '2024-02-25'],
    mtd: ['2024-02-01', '2024-02-29'],
    last_month: ['2024-01-01', '2024-01-31'],
    qtd: ['2024-01-01', '2024-02-29'],
    last_quarter: ['2023-10-01', '2023-12-31'],
    ytd: ['2024-01-01', '2024-02-29'],
    last_year: ['2023-01-01', '2023-12-31'],
    '3m': ['2023-11-30', '2024-02-29'],
    '12m': ['2023-03-01', '2024-02-29'],
  });
});

test('presets: the aliases, all, and what is not a preset', () => {
  for (const [alias, preset] of [['this_month', 'mtd'], ['this_quarter', 'qtd'], ['this_year', 'ytd']]) {
    assert.deepEqual(presetRange(alias, '2026-05-17'), presetRange(preset, '2026-05-17'));
  }
  assert.equal(presetRange('all', '2026-05-17'), null);
  for (const unknown of ['nope', '0d', '0m', 'd', '', null, 'last_decade']) {
    assert.equal(presetRange(unknown, '2026-05-17'), undefined, String(unknown));
  }
  assert.equal(presetRange('7d', '2026-02-30'), undefined);
});

test('one list of presets: each name has a period and a label in each language; a default is a preset or two days', async () => {
  const { MESSAGES } = await import('../src/i18n.js');
  for (const preset of [...NAMED, ...DEFAULT_PRESETS]) {
    assert.ok(isPreset(preset), preset);
  }
  for (const preset of NAMED) {
    for (const lang of Object.keys(MESSAGES)) {
      assert.ok(MESSAGES[lang][`period.${preset}`], `${lang}: period.${preset}`);
    }
  }
  for (const text of ['last_month', ' last_quarter ', '30d', '6m', 'this_year', 'all', '2026-06-01, 2026-11-30', '2026-06-01,2026-11-30']) {
    assert.equal(isPeriodDefault(text), true, text);
  }
  for (const text of ['lastmonth', 'previous_month', '0d', '', '2026-02-30, 2026-03-01', '2026-06-01', '2026-06-01, 2026-07-01, 2026-08-01', 'last_month,']) {
    assert.equal(isPeriodDefault(text), false, text);
  }
});

test('timeAxisLabels: a few periods of the grain, on their own points, never crowded', () => {
  const weeks = Array.from({ length: 14 }, (_, index) => new Date(Date.UTC(2026, 5, 29 + 7 * index)).toISOString().slice(0, 10));
  const labels = timeAxisLabels(weeks, 'week', { count: 7 });
  assert.deepEqual(labels.map((label) => label.text), ['Jun 29', 'Jul 13', 'Jul 27', 'Aug 10', 'Aug 24', 'Sep 7', 'Sep 21']);
  assert.ok(labels.every(({ day }) => weeks.includes(day)));
  // The year when it changes; a month with its year on the first and on January
  assert.deepEqual(timeAxisLabels(['2025-12-22', '2025-12-29', '2026-01-05'], 'week').map((label) => label.text), ['Dec 22', 'Dec 29', 'Jan 5, 2026']);
  assert.deepEqual(timeAxisLabels(['2025-11-01', '2025-12-01', '2026-01-01'], 'month').map((label) => label.text), ['Nov 2025', 'Dec', 'Jan 2026']);
  assert.deepEqual(timeAxisLabels(['2026-07-01', '2026-10-01'], 'quarter').map((label) => label.text), ['Q3 2026', 'Q4 2026']);
  assert.deepEqual(timeAxisLabels(['2025-01-01', '2026-01-01'], 'year').map((label) => label.text), ['2025', '2026']);
  assert.equal(timeAxisLabels(weeks, null), null);
  assert.equal(timeAxisLabels([], 'week'), null);
});
