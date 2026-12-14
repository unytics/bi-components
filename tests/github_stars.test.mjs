// docs/examples/github-stars.js: the history of the stars of a repository, from api.github.com, in the browser
import assert from 'node:assert/strict';
import test from 'node:test';
import { StarHistoryError, starHistory } from '../docs/examples/github-stars.js';

const DAY = 24 * 3600;
const WEEK = 7 * DAY;
const NOW = Date.parse('2026-12-14T12:00:00Z');
const THIS_WEEK = Date.parse('2026-12-13T00:00:00Z') / 1000;   // a Sunday

// A GitHub answering stargazers_count and weeks of stars, newest first, 30 per page; records what is asked
function github({ stars, weeks, status = 200, headers = {} }) {
  const asked = [];
  const fetch = async (url, { headers: sent }) => {
    const address = new URL(url);
    asked.push({ path: address.pathname + address.search, version: sent['X-GitHub-Api-Version'] });
    const respond = (body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
    if (status !== 200) return respond({ message: 'API rate limit exceeded' });
    if (!address.pathname.endsWith('/history')) return respond({ stargazers_count: stars });
    const page = Number(address.searchParams.get('page'));
    const next = page * 30 < weeks.length ? { link: `<${url}>; rel="next"` } : {};
    return respond(weeks.slice((page - 1) * 30, page * 30), next);
  };
  return { fetch, asked };
}

const weekly = (totals) => totals.map((total, index) => ({ week: THIS_WEEK - index * WEEK, total, days: [total, 0, 0, 0, 0, 0, 0] }));

test('one point a week, the last one today at stargazers_count, the first at 0', async () => {
  const { fetch, asked } = github({ stars: 10, weeks: weekly([1, 0, 4, 5, 0, 0]) });
  const points = await starHistory('unytics/bigfunctions', { fetch, now: NOW });
  assert.deepEqual(points, [
    { date: '2026-11-21', nb_stars: 0 },
    { date: '2026-11-28', nb_stars: 5 },
    { date: '2026-12-05', nb_stars: 9 },
    { date: '2026-12-12', nb_stars: 9 },
    { date: '2026-12-14', nb_stars: 10 },
  ]);
  // The weeks before the first star are not asked for
  assert.deepEqual(asked, [
    { path: '/repos/unytics/bigfunctions', version: '2022-11-28' },
    { path: '/repos/unytics/bigfunctions/stargazers/history?per_page=30&page=1', version: '2026-03-10' },
  ]);
});

test('the pages are read only until the first star', async () => {
  const totals = Array.from({ length: 100 }, (_, index) => (index < 45 ? 2 : 0));
  const { fetch, asked } = github({ stars: 90, weeks: weekly(totals) });
  const points = await starHistory('owner/name', { fetch, now: NOW });
  assert.equal(asked.length, 3);   // the repository, then pages 1 and 2 of 4
  assert.equal(points.at(-1).nb_stars, 90);
  assert.equal(points[0].nb_stars, 0);
  assert.ok(points.every((point, index) => index === 0 || point.date > points[index - 1].date));
});

test('a repository without stars: one point, no page of weeks', async () => {
  const { fetch, asked } = github({ stars: 0, weeks: [] });
  assert.deepEqual(await starHistory('owner/name', { fetch, now: NOW }), [{ date: '2026-12-14', nb_stars: 0 }]);
  assert.equal(asked.length, 1);
});

test('the rate limit of a browser without sign-in is said as such', async () => {
  for (const [status, headers] of [[403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1797287867' }], [429, {}]]) {
    const { fetch } = github({ status, headers });
    await assert.rejects(starHistory('owner/name', { fetch, now: NOW }), (error) => error instanceof StarHistoryError && /60 requests per hour/.test(error.message));
  }
});

test('an unknown repository, a wrong name, no network', async () => {
  await assert.rejects(starHistory('owner/missing', { fetch: github({ status: 404 }).fetch }), /does not exist/);
  await assert.rejects(starHistory('https://github.com/owner/name', { fetch: github({ stars: 1 }).fetch }), /owner\/name/);
  await assert.rejects(starHistory('owner/name', { fetch: async () => { throw new TypeError('Failed to fetch'); } }), /cannot be reached/);
});
