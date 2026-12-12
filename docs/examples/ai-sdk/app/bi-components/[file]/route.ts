// What the frames of embedDashboard load: bi-components.js, then layout.css, inter.woff2, echarts.js and ssf.js from the same
// folder, and bi-components-outputs.js for a page with outputs. Here the dist/ of the repository (`npm run build` at its
// root); in your app, a copy of the dist/ folder of the package, or jsDelivr with a pinned version.
//
// A frame has no origin of its own ("null"): it loads layout.css, echarts.js and ssf.js with crossorigin, and a font
// is always fetched with CORS, so they need the CORS header.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const TYPES: Record<string, string> = {
  'bi-components.js': 'text/javascript; charset=utf-8',
  'echarts.js': 'text/javascript; charset=utf-8',
  'ssf.js': 'text/javascript; charset=utf-8',
  'bi-components-outputs.js': 'text/javascript; charset=utf-8',  // the tabs of a page with two outputs or more
  'layout.css': 'text/css; charset=utf-8',
  'inter.woff2': 'font/woff2',  // the font of layout.css
};

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!Object.hasOwn(TYPES, file)) {
    return new Response('Not found', { status: 404 });
  }
  const body = await readFile(path.resolve(process.cwd(), '../../../dist', file));
  return new Response(body, { headers: { 'content-type': TYPES[file], 'access-control-allow-origin': '*' } });
}
