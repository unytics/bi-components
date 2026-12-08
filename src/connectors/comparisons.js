// The period a period is compared with, by each comparison method, and the periods of a time series. Pure
// functions on days, "YYYY-MM-DD" text computed in UTC. The layer of the engines (engine_layer.js) uses them to
// compare periods; the components use them to show the period compared with.
//
// The port of python/src/bi_components/comparisons.py; tests/fixtures/comparison_ranges.json checks both.

const DAY_MS = 86400000;
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();  // month 1-12

export const addDays = (day, days) => iso(new Date(toDate(day).getTime() + days * DAY_MS));

// The number of days of [start, end], both included
export const daysIn = ([start, end]) => Math.round((toDate(end) - toDate(start)) / DAY_MS) + 1;

// `day` moved by whole months, on the last day of the month when it has fewer days: 2024-02-29 plus a year is
// 2025-02-28, as in DuckDB.
export function addMonths(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const index = year * 12 + month - 1 + months;
  const newYear = Math.floor(index / 12);
  const newMonth = index - newYear * 12 + 1;
  const text = (number, width) => String(number).padStart(width, '0');
  return `${text(newYear, 4)}-${text(newMonth, 2)}-${text(Math.min(date, daysInMonth(newYear, newMonth)), 2)}`;
}

// The comparison methods this module computes, and what a page may call them. An engine declares the ones it
// answers in its capabilities (`comparisons`); an engine may have others, which it computes itself.
//   prev_period  the period just before, of the same length: 1-31 March -> 29 January-28 February (31 days)
//   mom          the same days a month before: 1-31 March -> 1-28 February
//   yoy          the same dates a year before, date for date: 1-31 March 2026 -> 1-31 March 2025
//   yoy_364      364 days before, the same weekdays (the retail convention): Monday 2 March 2026 -> Monday 3 March 2025
// A day that does not exist in the month before (29, 30, 31) is compared with its last day: 29 February 2028 with
// 28 February 2027, 31 March with 28 (or 29) February. The period compared with goes from the day its start moves
// back to, to the day its end moves back to, and holds every day that moves into the period: 1-30 November
// compares with 1-31 October (31 October moves onto 30 November); 29 February-31 March 2024 with 28 February-31
// March 2023; 28 February-1 March 2025 with 28 February-1 March 2024, 29 February included.
export const COMPARISON_METHODS = {
  yoy: 'Same period, a year before',
  mom: 'Same period, a month before',
  prev_period: 'The period just before',
  yoy_364: 'Same weekdays, 364 days before',
};

// How a day of the period compared with is moved onto the current period (`sign` 1), or back (`sign` -1).
// `days`: the length of the current period (prev_period).
export function shiftOf(method, days) {
  if (method === 'yoy') {
    return (day, sign) => addMonths(day, 12 * sign);
  }
  if (method === 'mom') {
    return (day, sign) => addMonths(day, sign);
  }
  if (method === 'yoy_364') {
    return (day, sign) => addDays(day, 364 * sign);
  }
  if (method === 'prev_period') {
    return (day, sign) => addDays(day, days * sign);
  }
  throw new Error(`Unknown comparison method: ${String(method).slice(0, 50)}`);
}

// The first day of the period of a day (weeks start on Monday, as in Cube and DuckDB).
export function truncate(day, granularity) {
  if (granularity === 'week') {
    return addDays(day, -((toDate(day).getUTCDay() + 6) % 7));
  }
  if (granularity === 'month') {
    return `${day.slice(0, 8)}01`;
  }
  if (granularity === 'quarter') {
    const month = 3 * Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1;
    return `${day.slice(0, 5)}${String(month).padStart(2, '0')}-01`;
  }
  if (granularity === 'year') {
    return `${day.slice(0, 4)}-01-01`;
  }
  return day;
}

// The period compared with: the days its ends move back to, and every day that moves into [start, end]. Moving by
// months is not exact at the end of a month, so both ends are moved one day at a time: 1 February-30 April compares
// with 1 January-31 March, since 31 March moves onto 30 April.
export function periodBefore([start, end], shift) {
  let first = shift(start, -1);
  let last = shift(end, -1);
  while (shift(first, 1) < start) {
    first = addDays(first, 1);
  }
  while (shift(addDays(first, -1), 1) >= start) {
    first = addDays(first, -1);
  }
  while (shift(last, 1) > end) {
    last = addDays(last, -1);
  }
  while (shift(addDays(last, 1), 1) <= end) {
    last = addDays(last, 1);
  }
  // And the days its ends move back to, date for date: 29 February 2024 compares from 28 February 2023, which moves
  // onto 28 February 2024, and November with the whole of October
  const back = [shift(start, -1), shift(end, -1)];
  return first <= last ? [first < back[0] ? first : back[0], last > back[1] ? last : back[1]] : back;
}

// The period a period is compared with, by a method of COMPARISON_METHODS: ["YYYY-MM-DD", "YYYY-MM-DD"].
//   comparisonRange('yoy', ['2026-03-01', '2026-03-31'])  ->  ['2025-03-01', '2025-03-31']
export const comparisonRange = (method, period) => periodBefore(period, shiftOf(method, daysIn(period)));

// Whether the periods of the period before, moved by the comparison, are periods of the current one: then the
// engine can group the period before at the same granularity. A month moved by a year is a month; a week moved
// by a year is not a week, so the period before is asked by day and grouped again here.
export function alignedPeriods(comparison, granularity, days) {
  if (!granularity || granularity === 'day') {
    return true;
  }
  if (comparison === 'yoy') {
    return ['month', 'quarter', 'year'].includes(granularity);
  }
  if (comparison === 'mom') {
    return granularity === 'month';
  }
  if (comparison === 'yoy_364') {
    return granularity === 'week';
  }
  return granularity === 'week' && days % 7 === 0;
}
