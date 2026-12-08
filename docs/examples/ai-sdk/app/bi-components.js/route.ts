// The components the frames of embedDashboard load: dist/bi-components.js of the repository (`npm run build` at its
// root). In your app, serve the file of the package, or pin the one of jsDelivr.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function GET() {
  const file = await readFile(path.resolve(process.cwd(), '../../../dist/bi-components.js'));
  return new Response(file, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
}
