// The two accounts of the live demo, read by the page (index.html), by the workflow that creates them
// (scripts/supabase_demo_users.mjs) and by the live check (tests/supabase.demo.live.mjs). The static page
// (docs/examples/supabase) and its sandbox source (docs/examples/supabase-sandbox) each have this file, the same.
//
// Their passwords are public on purpose: the accounts can only read the sales of their own store through
// bi.bi_query, and the project allows no sign-up. Never do this with accounts that can see real data.
export const ACCOUNTS = [
  { id: 'north', label: 'Store North', store: 'North', email: 'north@demo.example.com', password: 'bi-components-demo-north' },
  { id: 'south', label: 'Store South', store: 'South', email: 'south@demo.example.com', password: 'bi-components-demo-south' },
];
