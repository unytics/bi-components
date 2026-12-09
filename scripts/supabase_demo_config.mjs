// Writes docs/examples/supabase/config.js, the project of the live demo, from SUPABASE_URL and SUPABASE_ANON_KEY:
// run by .github/workflows/publish-docs.yml before the site is built. Only the URL and the publishable key, which
// every page that calls Supabase from a browser shows: never the secret key, never the connection string of the
// database. Without them, the file stays empty and the page says "demo not configured".
import { writeFileSync } from 'node:fs';

const FILE = new URL('../docs/examples/supabase/config.js', import.meta.url);

export function demoConfig({ url = '', key = '' } = {}) {
  url = String(url).trim().replace(/\/+$/, '');
  key = String(key).trim();
  if (!url && !key) {
    return null;
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) {
    throw new Error('SUPABASE_URL is not the URL of a project: https://<ref>.supabase.co');
  }
  if (key.startsWith('sb_secret_') || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('SUPABASE_ANON_KEY is not a publishable key (sb_publishable_...): it is never written in a page');
  }
  return `// The project of the live demo, written at publish time by scripts/supabase_demo_config.mjs
export const SUPABASE_URL = ${JSON.stringify(url)};
export const SUPABASE_PUBLISHABLE_KEY = ${JSON.stringify(key)};
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const text = demoConfig({ url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY });
    if (text) {
      writeFileSync(FILE, text);
      console.log('docs/examples/supabase/config.js: the project of the demo');
    }
    else {
      console.log('::warning::SUPABASE_URL and SUPABASE_ANON_KEY are not set: the Supabase demo says "demo not configured"');
    }
  }
  catch (error) {
    console.log(`::error::${error.message}`);
    process.exit(1);
  }
}
