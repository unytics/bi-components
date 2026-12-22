// The links of a page with a dashboard script. The script knows the figures: an address it writes could carry them to another
// site, when someone opens it. So an output takes from it only the addresses the page already had, and those of the hosts
// its sender names (linkHosts). Pure module.
import { inlinesOf, readMarkdown } from '../markdown.js';
import { sourceOfNode } from '../markdown_check.js';
import { elements } from './tree.js';

// Every address written in a page: href, the `link` of a component or of an output, the links of a <bi-markdown>
export function linksOf(root) {
  const links = new Set();
  for (const node of elements(root)) {
    [node.attrs.href, node.attrs.link].filter((address) => address !== undefined).forEach((address) => links.add(address.trim()));
    if (node.tag === 'bi-markdown') {
      Array.from(inlinesOf(readMarkdown(sourceOfNode(node)).blocks)).filter(({ node: inline }) => inline.type === 'link').forEach(({ node: inline }) => links.add(inline.href));
    }
  }
  return links;
}

// An address that leaves the page: with a scheme, //host, or one a column of the data starts ({url})
const LEAVES = /^\s*([a-z][a-z\d+.-]*:|[\\/]{2}|\{)/i;

// Why an address the script wrote is refused, or null. hosts: linkHosts, or null
export function refusedLink(address, { written, hosts }) {
  const text = address.replace(/[\t\n\r]/g, '');
  if (written.has(address) || !LEAVES.test(text)) {
    return null;
  }
  let host = '';
  try {
    ({ host } = new URL(text));
  }
  catch {
    // (no host: refused)
  }
  if (host && hosts?.includes(host)) {
    return null;
  }
  const what = host ? `a link to ${host}` : `the link "${address.slice(0, 60)}"`;
  const fix = host ? `add ${host} to linkHosts (link_hosts in Python, --link-host on the command line), or write the link in the page` : 'write it in the page';
  return `The dashboard script wrote ${what}, which an output refuses: an address can carry figures to another site. If it is yours, ${fix}.`;
}
