// resolveQuery for the sandboxed dashboard: one request per query to the server, with who is looking, so each
// component draws as soon as its own answer arrives. The server checks each query again and applies the rights of
// the viewer.
//
//   POST url   { profile, queries: { q: query } }  ->  { answers: { q: { contract, columns, rows, meta } | { contract, error } } }
import { httpResolver } from 'bi-components';

export function createResolveQuery(url, body) {
  return httpResolver(url, { body });
}

// The folder of bi-components.js, echarts.js and ssf.js, named once in index.html
export const LIBRARY = new URL(document.querySelector('meta[name="bi-components-libraries"]').content, location.href);

// The viewers of the server (docs/examples/server/identity.py): their rights are applied there
export const PROFILES = {
  global_hq: 'Global HQ: every country',
  western_europe: 'Western Europe: France, Germany, Spain',
  unprovisioned: 'Unprovisioned: no country, refused',
};
