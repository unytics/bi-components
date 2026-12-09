// The project of the live demo. Empty in the repository: .github/workflows/publish-docs.yml writes this file at
// publish time from the repository secrets SUPABASE_URL and SUPABASE_ANON_KEY (the publishable key, public by
// design, as every page that calls Supabase from a browser shows it). Empty, the page says "demo not configured".
//
// To run the page on a project of yours, put its URL and its publishable key here (Project Settings > API Keys).
// Never the secret key (sb_secret_...): it skips row-level security.
export const SUPABASE_URL = '';
export const SUPABASE_PUBLISHABLE_KEY = '';
