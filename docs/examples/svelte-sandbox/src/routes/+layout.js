// Every page is written to HTML at build time (adapter-static): a folder of static files, for GitHub Pages or any
// static host. The sandboxed frame is created in the browser (src/routes/+page.svelte). A folder per page
// (index.html): the addresses GitHub Pages serves.
export const prerender = true;
export const trailingSlash = 'always';
