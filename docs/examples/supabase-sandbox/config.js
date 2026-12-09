// The project the page signs in to. Empty in the repository: the site does not run this page (it runs the static
// version, ../supabase, whose config.js is written at publish time), so it says "demo not configured".
//
// To run it, put the URL and the publishable key of a project here (Project Settings > API Keys): the project of
// the live demo, or one of yours set up as ../supabase/README.md says. Never the secret key (sb_secret_...): it
// skips row-level security.
export const SUPABASE_URL = '';
export const SUPABASE_PUBLISHABLE_KEY = '';
