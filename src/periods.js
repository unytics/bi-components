// Periods of a dashboard, as ["YYYY-MM-DD", "YYYY-MM-DD"] ranges (both days included).
//
// Pure functions, no DOM: this file runs in the browser and in Node (tests). Dates are computed in UTC,
// so a range never moves by a day with the time zone of the viewer.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;

// "2026-03-15" -> milliseconds (UTC), or null when it is not a real day
function parse(text) {
  const match = DATE.exec(text);
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
}

const format = (time) => new Date(time).toISOString().slice(0, 10);

// The same day `months` months earlier or later. A day the month does not have becomes its last one:
// 31 March minus one month is 28 (or 29) February.
function shiftMonths(time, months) {
  const date = new Date(time);
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(date.getUTCDate(), lastDay));
}

// The period a comparison looks at:
// - yoy: both dates one year earlier (29 February becomes 28)
// - mom: both dates one month earlier (a day the month does not have becomes its last one)
// - prev_period: the same number of days, ending the day before `start`
// Returns null when the range or the method is not understood: there is then nothing to compare with.
export function previousRange(range, method) {
  if (!Array.isArray(range) || range.length !== 2) {
    return null;
  }
  const start = parse(range[0]);
  const end = parse(range[1]);
  if (start === null || end === null || end < start) {
    return null;
  }
  if (method === 'yoy') {
    return [format(shiftMonths(start, -12)), format(shiftMonths(end, -12))];
  }
  if (method === 'mom') {
    return [format(shiftMonths(start, -1)), format(shiftMonths(end, -1))];
  }
  if (method === 'prev_period') {
    return [format(start - (end - start) - DAY_MS), format(start - DAY_MS)];
  }
  return null;
}

// The period of a preset of <period-filter>, ending on `today` ("YYYY-MM-DD"). Weeks start on Monday.
// - all: null (no period)
// - today, yesterday
// - <N>d: the last N days; <N>m: the last N months (both end today)
// - wtd, mtd (this_month), qtd (this_quarter), ytd (this_year): from the start of the week, month, quarter or
//   year to today
// - last_week, last_month, last_quarter, last_year: the previous one, whole
// Returns undefined for a preset it does not know, or for a day that is not one.
export function presetRange(preset, today) {
  const end = parse(today);
  if (end === null) {
    return undefined;
  }
  const word = String(preset ?? '').trim();
  const date = new Date(end);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const range = (start, last = end) => [format(start), format(last)];
  const days = /^(\d+)d$/.exec(word);
  const months = /^(\d+)m$/.exec(word);
  if (days && Number(days[1]) > 0) {
    return range(end - (Number(days[1]) - 1) * DAY_MS);
  }
  if (months && Number(months[1]) > 0) {
    return range(shiftMonths(end, -Number(months[1])) + DAY_MS);
  }
  const monday = end - ((date.getUTCDay() + 6) % 7) * DAY_MS;
  const firstOfMonth = Date.UTC(year, month, 1);
  const quarter = Date.UTC(year, month - (month % 3), 1);
  switch (word) {
    case 'all':
      return null;
    case 'today':
      return range(end);
    case 'yesterday':
      return range(end - DAY_MS, end - DAY_MS);
    case 'wtd':
      return range(monday);
    case 'last_week':
      return range(monday - 7 * DAY_MS, monday - DAY_MS);
    case 'mtd':
    case 'this_month':
      return range(firstOfMonth);
    case 'last_month':
      return range(shiftMonths(firstOfMonth, -1), firstOfMonth - DAY_MS);
    case 'qtd':
    case 'this_quarter':
      return range(quarter);
    case 'last_quarter':
      return range(shiftMonths(quarter, -3), quarter - DAY_MS);
    case 'ytd':
    case 'this_year':
      return range(Date.UTC(year, 0, 1));
    case 'last_year':
      return range(Date.UTC(year - 1, 0, 1), Date.UTC(year - 1, 11, 31));
    default:
      return undefined;
  }
}
