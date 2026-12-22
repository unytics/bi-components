import {
  dataOf
} from "./host-JLRNSXQ2.js";
import "./host-HCQLGA4G.js";
import "./host-ZFPK7RSZ.js";
import {
  validateDashboard
} from "./host-QNYXL4O2.js";
import {
  MANIFEST
} from "./host-E5UH7JOA.js";

// packages/markdoc/index.js
import Markdoc from "@markdoc/markdoc";
var PARAMS_ATTRIBUTE = "params";
var QUERY_KINDS = /* @__PURE__ */ new Set(["chart", "value", "table", "explore"]);
var LIST_TYPES = /* @__PURE__ */ new Set(["measures", "dimensions", "formats"]);
function markdocType(definition) {
  if (definition.type === "boolean") {
    return "Boolean";
  }
  if (definition.type === "integer") {
    return "Number";
  }
  if (definition.type === "json") {
    return ["Object", "Array", "String"];
  }
  if (definition.type === "enum") {
    return definition.list ? ["String", "Array", "Boolean"] : ["String", "Boolean"];
  }
  if (LIST_TYPES.has(definition.type) || definition.list) {
    return ["String", "Array"];
  }
  if (definition.type === "text" || definition.type === "css-length") {
    return ["String", "Number"];
  }
  return "String";
}
function attributeSchema(definition, required) {
  const schema = { type: markdocType(definition), description: definition.description };
  if (definition.type === "enum" && !definition.open && !definition.list) {
    schema.matches = [...definition.values, true, false];
  }
  if (required) {
    schema.required = true;
  }
  return schema;
}
function markdocSchema({ manifest = MANIFEST } = {}) {
  const tags = {};
  for (const [tag, definition] of Object.entries(manifest.tags)) {
    if (definition.internal || definition.content === "markdown") {
      continue;
    }
    const required = new Set((definition.requires || []).filter((group) => group.length === 1).map(([attribute]) => attribute));
    const attributes = {};
    for (const [attribute, attributeDefinition] of Object.entries(definition.attributes)) {
      if (!attributeDefinition.internal) {
        attributes[attribute] = attributeSchema(attributeDefinition, required.has(attribute));
      }
    }
    if (QUERY_KINDS.has(definition.kind)) {
      attributes[PARAMS_ATTRIBUTE] = { type: "Object", description: 'Anything else the engine reads: params={scope: "like_for_like"} becomes param-scope="like_for_like".' };
    }
    tags[tag] = {
      render: tag,
      ...definition.content ? {} : { selfClosing: true },
      // A value is in a sentence: Markdoc keeps it in its paragraph
      ...tag === "bi-value" ? { inline: true } : {},
      description: definition.summary,
      attributes
    };
  }
  return { tags };
}
function htmlAttributes(attributes) {
  const output = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (value === void 0 || value === null || value === false) {
      continue;
    }
    if (name === PARAMS_ATTRIBUTE && typeof value === "object" && !Array.isArray(value)) {
      for (const [param, paramValue] of Object.entries(value)) {
        if (paramValue !== void 0 && paramValue !== null) {
          output[`param-${param.replace(/_/g, "-")}`] = String(paramValue);
        }
      }
      continue;
    }
    if (value === true) {
      output[name] = "";
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string" || typeof item === "number")) {
      output[name] = value.join(", ");
    } else if (typeof value === "object") {
      output[name] = JSON.stringify(value);
    } else {
      output[name] = value;
    }
  }
  return output;
}
function textOf(node) {
  const nodes = Array.from(node.walk());
  const fences = nodes.filter((child) => child.type === "fence");
  if (fences.length) {
    return fences.map((fence) => fence.attributes.content).join("\n").trim();
  }
  return nodes.map((child) => child.type === "text" ? child.attributes.content : ["softbreak", "hardbreak"].includes(child.type) ? "\n" : "").join("").trim();
}
var HEADING = /^h[1-6]$/;
function sections(children) {
  const level = children.find((child) => Markdoc.Tag.isTag(child) && HEADING.test(child.name))?.name;
  if (!level) {
    return children;
  }
  const out = [];
  let current = null;
  for (const child of children) {
    if (Markdoc.Tag.isTag(child) && child.name === level) {
      current = new Markdoc.Tag("section", {}, []);
      out.push(current);
    }
    if (current) {
      current.children.push(child);
    } else {
      out.push(child);
    }
  }
  return out;
}
function requiresCheck(groups) {
  const several = groups.filter((group) => group.length > 1);
  if (!several.length) {
    return void 0;
  }
  return (node) => several.filter((group) => !group.some((attribute) => node.attributes[attribute] !== void 0)).map((group) => ({ id: "attribute-missing-required", level: "error", message: `Missing required attribute: one of ${group.map((name) => `'${name}'`).join(", ")}` }));
}
function markdocTags({ manifest = MANIFEST } = {}) {
  const { tags } = markdocSchema({ manifest });
  for (const [tag, schema] of Object.entries(tags)) {
    const definition = manifest.tags[tag];
    const validate = requiresCheck(definition.requires || []);
    if (validate) {
      schema.validate = validate;
    }
    schema.transform = (node, config) => {
      const attributes = htmlAttributes(node.transformAttributes(config));
      if (["sql", "json"].includes(definition.content)) {
        return new Markdoc.Tag(tag, attributes, [textOf(node)]);
      }
      const children = node.transformChildren(config);
      return new Markdoc.Tag(tag, attributes, definition.content === "sections" ? sections(children) : children);
    };
  }
  return tags;
}
function markdocConfig({ manifest = MANIFEST } = {}) {
  return { tags: markdocTags({ manifest }) };
}
function renderMarkdoc(source, { config = markdocConfig() } = {}) {
  return Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
}
var escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function validateMarkdoc(source, { setup, measures, capabilities, dictionary, config, manifest = MANIFEST } = {}) {
  const used = config ?? markdocConfig({ manifest });
  const ast = Markdoc.parse(String(source ?? ""));
  const ours = new Set(Object.keys(manifest.tags));
  const tagAt = /* @__PURE__ */ new Map();
  for (const node of ast.walk()) {
    if (node.type === "tag" && ours.has(node.tag) && node.lines?.length) {
      tagAt.set(node.lines[0] + 1, node.tag);
    }
  }
  const errors = [];
  const warnings = [];
  for (const { error, lines } of Markdoc.validate(ast, used)) {
    const line2 = (lines?.[0] ?? 0) + 1;
    const tag = tagAt.get(line2);
    const problem = { code: error.id, line: line2, ...tag ? { tag } : {}, message: error.message };
    const unknown = error.id === "attribute-undefined" && tag ? error.message.match(/'([^']+)'/)?.[1] : null;
    const meant = unknown && Object.entries(manifest.tags[tag].attributes).find(([, definition]) => definition.mistakes?.includes(unknown))?.[0];
    if (meant) {
      problem.attribute = unknown;
      problem.message = `${error.message}. Did you mean '${meant}'?`;
    }
    if (error.id === "tag-undefined" && manifest.tags[error.message.match(/'([^']+)'/)?.[1]]?.content === "markdown") {
      problem.message = `${error.message}: write the Markdown directly in the page, with {% bi-value /%} for each figure`;
    }
    (["warning", "info", "debug"].includes(error.level) ? warnings : errors).push(problem);
  }
  const html = Markdoc.renderers.html(Markdoc.transform(ast, used));
  if (errors.some((problem) => problem.code === "tag-undefined" || problem.code.startsWith("missing-"))) {
    return { ok: false, errors, warnings, html };
  }
  const sourceLines = [];
  for (const node of ast.walk()) {
    if (node.type === "tag" && ours.has(node.tag)) {
      sourceLines.push((node.lines?.[0] ?? 0) + 1);
    }
  }
  const opening = new RegExp(`<(${Array.from(ours).map(escapeRegExp).join("|")})(?=[\\s>])`, "g");
  const htmlLines = [];
  let line = 1;
  let last = 0;
  const spread = html.replace(opening, (match, name, offset) => {
    line += (html.slice(last, offset).match(/\n/g) || []).length + 1;
    last = offset;
    htmlLines.push(line);
    return `
${match}`;
  });
  const toSource = (htmlLine) => {
    let index = -1;
    htmlLines.forEach((start, position) => {
      if (start <= htmlLine) index = position;
    });
    return index >= 0 ? sourceLines[index] ?? null : null;
  };
  const data = dataOf({ measures, capabilities, dictionary });
  const checked = validateDashboard(spread, {
    setup,
    dictionary: data.names ?? void 0,
    capabilities: data.capabilities ?? void 0,
    manifest
  });
  const reported = new Set(errors.map((problem) => problem.line));
  const located = (problem) => ({ ...problem, line: toSource(problem.line) });
  const again = (problem) => reported.has(problem.line) && ["missing-attribute", "invalid-value"].includes(problem.code);
  errors.push(...checked.errors.map(located).filter((problem) => !again(problem)));
  warnings.push(...checked.warnings.map(located));
  const byLine = (a, b) => (a.line ?? 0) - (b.line ?? 0);
  return { ok: !errors.length, errors: errors.sort(byLine), warnings: warnings.sort(byLine), html };
}
export {
  PARAMS_ATTRIBUTE,
  markdocConfig,
  markdocSchema,
  markdocTags,
  renderMarkdoc,
  validateMarkdoc
};
