// The files of <source-table url="...">: downloaded (again after a network error or a 5xx), unzipped when they
// are gzip, and read in the format they have. Pure functions but `fetch`, `DecompressionStream` and `setTimeout`,
// which the browser and Node both have.
import { msg } from '../i18n.js';

export const FORMATS = ['parquet', 'csv', 'tsv', 'json'];

// "data/sales.csv.gz?v=2" -> { format: "csv", gzip: true }. The path only: a query string names no format.
export function formatOfName(url) {
  let path = String(url ?? '');
  try {
    path = new URL(path, 'http://localhost/').pathname;
  }
  catch {
    path = path.split(/[?#]/)[0];
  }
  const match = path.toLowerCase().match(/\.(parquet|csv|tsv|txt|json|ndjson|jsonl|geojson)(\.gz)?$/);
  const gzip = /\.gz$/i.test(path);
  if (!match) {
    return { format: null, gzip };
  }
  const format = { txt: 'csv', ndjson: 'json', jsonl: 'json', geojson: 'json' }[match[1]] || match[1];
  return { format, gzip };
}

// The format a Content-Type names, or null: "application/vnd.sdmx.data+csv; version=2" -> "csv"
export function formatOfContentType(contentType) {
  const type = String(contentType ?? '').toLowerCase().split(';')[0].trim();
  if (/parquet/.test(type)) return 'parquet';
  if (/tab-separated/.test(type)) return 'tsv';
  if (/csv|comma-separated/.test(type)) return 'csv';
  if (/json/.test(type)) return 'json';
  return null;
}

// What the first bytes say: "PAR1" is Parquet, 1f 8b is gzip, "[" or "{" is JSON; null when they say nothing
export function formatOfBytes(bytes) {
  if (!bytes?.length) {
    return null;
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x41 && bytes[2] === 0x52 && bytes[3] === 0x31) return 'parquet';
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip';
  let index = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;  // UTF-8 BOM
  while (index < bytes.length && index < 1024 && [0x20, 0x09, 0x0a, 0x0d].includes(bytes[index])) {
    index += 1;
  }
  return bytes[index] === 0x5b || bytes[index] === 0x7b ? 'json' : null;
}

// The format of a downloaded file: the `format` attribute, else the extension, else the Content-Type, else the
// first bytes (of the file unzipped), else CSV
export function detectFormat({ format, url, contentType, bytes }) {
  const given = String(format ?? '').trim().toLowerCase();
  if (given && !FORMATS.includes(given)) {
    throw new Error(`format="${format}": the formats are ${FORMATS.join(', ')}`);
  }
  if (given) {
    return given;
  }
  return formatOfName(url).format || formatOfContentType(contentType) || formatOfBytes(bytes) || 'csv';
}

export const isGzip = (bytes) => Boolean(bytes?.length > 1 && bytes[0] === 0x1f && bytes[1] === 0x8b);

// A gzip file unzipped in the page (a browser has already unzipped a response sent with Content-Encoding: gzip)
export async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Downloads a file. A network error, a 5xx, 408 or 429 is tried again (`retries` times, after `delayMs`, then
// twice as long); a file that cannot be downloaded gives an error that names it, in the language of the page.
export async function fetchWithRetry(url, { retries = 2, delayMs = 800, fetchImpl = globalThis.fetch, lang } = {}) {
  const page = lang ?? globalThis.document?.documentElement;
  for (let attempt = 0; ; attempt += 1) {
    let response;
    let reason;
    try {
      response = await fetchImpl(url, { cache: 'force-cache' });
      if (response.ok) {
        return response;
      }
      reason = `HTTP ${response.status}`;
    }
    catch (error) {
      if (error?.name === 'AbortError') {
        throw error;
      }
      reason = msg('error.download_network', {}, page);
    }
    const transient = !response || response.status >= 500 || [408, 429].includes(response.status);
    if (!transient || attempt >= retries) {
      throw new Error(msg('error.download', { url: shortUrl(url), reason }, page));
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs * 2 ** attempt));
  }
}

// An address short enough for a message: the host and the end of the path
function shortUrl(url) {
  const text = String(url);
  return text.length > 90 ? `${text.slice(0, 60)}…${text.slice(-25)}` : text;
}

// A file to give DuckDB: { format, bytes } (unzipped), or { format: "json", records } for JSON
export async function readSourceFile(url, { format, ...options } = {}) {
  const response = await fetchWithRetry(url, options);
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (isGzip(bytes)) {
    bytes = await gunzip(bytes);
  }
  const detected = detectFormat({ format, url, contentType: response.headers?.get?.('content-type'), bytes });
  if (detected === 'json') {
    return { format: 'json', records: parseJSON(new TextDecoder().decode(bytes)) };
  }
  return { format: detected, bytes };
}

// A JSON document, or JSON lines (one record per line)
export function parseJSON(text) {
  try {
    return JSON.parse(text);
  }
  catch (error) {
    const lines = text.split('\n').filter((line) => line.trim());
    if (lines.length < 2) {
      throw error;
    }
    return lines.map((line) => JSON.parse(line));
  }
}
