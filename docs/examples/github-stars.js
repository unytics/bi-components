// The history of the stars of a public GitHub repository, read by the page from the REST API of GitHub: no server,
// no token. starHistory('owner/name') answers [{date, nb_stars}], one point at the end of each week and the last
// one today, which is the stargazers_count of the repository.
//
// GET /repos/{owner}/{repo}: the number of stars today. GET /repos/{owner}/{repo}/stargazers/history (API version
// 2026-03-10): the stars gained per week, [{week (unix seconds), total, days}], newest first, 30 weeks per page.
// Going back from today, the number at the end of a week is the number today minus the stars gained after it. Pages
// are read one by one, only until the first star: a browser without sign-in has 60 requests per hour.
// https://docs.github.com/rest/activity/starring?apiVersion=2026-03-10#get-repository-star-history

const API = 'https://api.github.com';
const DAY = 24 * 3600 * 1000;
const WEEK = 7 * DAY;
const MAX_PAGES = 40;   // 23 years of weeks
const REPO = /^[\w.-]+\/[\w.-]+$/;

export class StarHistoryError extends Error {}

const day = (time) => new Date(time).toISOString().slice(0, 10);

async function get(path, { fetch = globalThis.fetch, version = '2022-11-28' } = {}) {
  let response;
  try {
    response = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': version } });
  } catch {
    throw new StarHistoryError('GitHub cannot be reached.');
  }
  if (response.status === 404) {
    throw new StarHistoryError('This repository does not exist, or is not public.');
  }
  const remaining = response.headers.get('x-ratelimit-remaining');
  if (response.status === 429 || (response.status === 403 && (remaining === '0' || response.headers.get('retry-after')))) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const at = reset ? `, until ${new Date(reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    throw new StarHistoryError(`GitHub answers 60 requests per hour to a browser without sign-in, and this one has used them${at}. Try again later.`);
  }
  if (!response.ok) {
    const { message } = await response.json().catch(() => ({}));
    throw new StarHistoryError(`GitHub answered ${response.status}${message ? `: ${message}` : ''}.`);
  }
  return { data: await response.json(), next: /rel="next"/.test(response.headers.get('link') || '') };
}

export async function starHistory(repo, { fetch, now = Date.now() } = {}) {
  repo = String(repo || '').trim();
  if (!REPO.test(repo)) {
    throw new StarHistoryError('Give a repository as owner/name.');
  }
  const { data: repository } = await get(`/repos/${repo}`, { fetch });
  const total = repository.stargazers_count || 0;
  const points = [{ date: day(now), nb_stars: total }];
  let stars = total;
  for (let page = 1; stars > 0 && page <= MAX_PAGES; page++) {
    const { data: weeks, next } = await get(`/repos/${repo}/stargazers/history?per_page=30&page=${page}`, { fetch, version: '2026-03-10' });
    for (const { week, total: gained } of [...weeks].sort((a, b) => b.week - a.week)) {
      const end = week * 1000 + WEEK - DAY;   // the last day of the week
      if (end < now - DAY && day(end) !== points.at(-1).date) {
        points.push({ date: day(end), nb_stars: Math.max(0, stars) });
      }
      stars -= Number(gained) || 0;
      if (stars <= 0) {
        points.push({ date: day(week * 1000 - DAY), nb_stars: 0 });   // the day before the week of the first star
        break;
      }
    }
    if (!next || weeks.length === 0) {
      break;
    }
  }
  return points.reverse();
}
