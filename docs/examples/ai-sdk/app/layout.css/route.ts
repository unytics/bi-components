// layout.css, next to bi-components.js: embedDashboard gives it to each frame, to lay out the dashboard (a grid, a
// card for each chart). dist/layout.css of the repository (`npm run build` at its root).
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function GET() {
  const file = await readFile(path.resolve(process.cwd(), '../../../dist/layout.css'));
  return new Response(file, { headers: { 'content-type': 'text/css; charset=utf-8' } });
}
