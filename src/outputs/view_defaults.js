// The view of the page at its defaults, in a document of the outputs: an attribute that reads a view value
// (sort-by="$sort|revenue desc", src/view.js) is written with its fallback, and one without a fallback is left out,
// so that the plan, the checks and the render see what the page shows before any click.
import { resolveAttributes } from '../view.js';

// root, changed in place; returns it
export function withViewDefaults(root) {
  const visit = (node) => {
    for (const child of node.children || []) {
      if (child.attrs) {
        child.attrs = resolveAttributes(child.attrs, {});
      }
      visit(child);
    }
  };
  visit(root);
  return root;
}
