// What the static outputs do with a component, as data: the verdicts of a definition (src/registry.js), read here and by
// the Python package (bi_components.outputs, from the manifest of dist/, or the file of `bi-components manifest`).
// Pure module, browser and Node.
//
// verdicts: { email, teams, slack, google_chat, xlsx, png, '*' (every channel not written) }, each:
//   'pass'
//   { refused: 'reason' }
//   { simplified: 'reason' }  or  { simplified: [reason, ...] }, each reason
//     'text'                                   always
//     { if: 'stacked' | ['horizontal', 'breakdown-by', '!stacked'], reason: 'text' }   when every condition holds
//     { drops: ['reference', 'annotations'] }  "drops reference and annotations in <channel>", of those written
//   (no reason left: the component passes)
// A condition is an attribute written and not "false"; with "!", one that is not. {channel} in a reason is the name of
// the channel: "the email", "Teams", "Slack", "Google Chat", "the file", "the image".
//
// problems: what a static output cannot draw, whatever its channel: [{ needs: 'bin-width', if: 'table', reason }]: an
// error when the condition holds and the attribute needed is absent or blank.

export const KINDS = ['email', 'teams', 'slack', 'google_chat', 'xlsx', 'png'];
export const CHANNEL_NAMES = Object.freeze({ email: 'the email', teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat', xlsx: 'the file', png: 'the image' });

const has = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== null && attrs[name] !== undefined && attrs[name] !== 'false';
const holds = (attrs, condition) => [].concat(condition ?? []).every((word) => (word.startsWith('!') ? !has(attrs, word.slice(1)) : has(attrs, word)));
const named = (text, kind) => text.replaceAll('{channel}', CHANNEL_NAMES[kind]);

// The verdict of one channel: { level: pass | simplified | refused, reason }
export function verdictIn(entry, attrs, kind) {
  if (entry === 'pass') {
    return { level: 'pass' };
  }
  if (typeof entry?.refused === 'string') {
    return { level: 'refused', reason: named(entry.refused, kind) };
  }
  const reasons = [];
  for (const item of [].concat(entry?.simplified ?? [])) {
    let reason = null;
    if (typeof item === 'string') {
      reason = item;
    }
    else if (item.drops) {
      const found = item.drops.filter((name) => has(attrs, name));
      reason = found.length ? `drops ${found.join(' and ')} in {channel}` : null;
    }
    else if (holds(attrs, item.if)) {
      reason = item.reason;
    }
    if (reason && !reasons.includes(named(reason, kind))) {
      reasons.push(named(reason, kind));
    }
  }
  return reasons.length ? { level: 'simplified', reason: reasons.join('; ') } : { level: 'pass' };
}

// The verdicts of a definition that writes none, by what it draws: a chart (an ECharts option, or outputs.svg) is an
// image in the email and the PNG and a table of its data in a message; a key figure is one everywhere but in a PNG;
// anything else is drawn by the live page only
const IMAGE = { email: 'pass', xlsx: 'pass', png: 'pass', '*': { simplified: 'is written as a table of its data in {channel}' } };
const FIGURE = { '*': 'pass', png: { refused: 'is not a chart: <output-png> draws charts only' } };
const PAGE = { '*': { refused: 'is drawn by the live page only: a static output cannot draw it' } };

export function typeVerdicts(definition) {
  if (definition.type === 'echarts' || typeof definition.outputs?.svg === 'function') {
    return IMAGE;
  }
  return isKeyFigure(definition) ? FIGURE : PAGE;
}

// A key figure: an element of one measure (kind value), whose value, comparison and trend the library asks
export const isKeyFigure = (definition) => definition.type === 'element' && definition.manifest?.kind === 'value' && !definition.query?.none;

// The entry of each channel, its own else that of '*', else those of its type: what the manifest of dist/ and the
// file of `bi-components manifest` write, for the Python package
export function channelVerdicts(definition) {
  const own = definition.outputs?.verdicts || {};
  const level = typeVerdicts(definition);
  return Object.fromEntries(KINDS.map((kind) => [kind, own[kind] ?? own['*'] ?? level[kind] ?? level['*']]));
}

// Every channel, from the entries of channelVerdicts: { email: { level, reason }, ... }
export function verdictsOf(entries, attrs = {}) {
  return Object.fromEntries(KINDS.map((kind) => [kind, verdictIn(entries[kind] ?? entries['*'], attrs, kind)]));
}

// The problems of a component in any static output: [{ attribute, reason }]
export function problemsOf(problems, attrs = {}) {
  return [].concat(problems ?? []).filter((problem) => holds(attrs, problem.if) && !String(attrs[problem.needs] ?? '').trim())
    .map((problem) => ({ attribute: problem.needs, reason: problem.reason }));
}

// What is wrong with verdicts written by hand, or null
export function verdictsProblem(verdicts) {
  if (typeof verdicts === 'function') {
    return 'outputs.verdicts is data, not a function: { email: \'pass\', teams: { simplified: \'is drawn as bars in Teams\' }, png: { refused: \'is not a chart\' } }, with conditions on the attributes in { simplified: [{ if: \'stacked\', reason }] } (docs/reference/define.md).';
  }
  if (!verdicts || typeof verdicts !== 'object' || Array.isArray(verdicts)) {
    return 'outputs.verdicts is an object: { email, teams, slack, google_chat, xlsx, png, \'*\' }, each \'pass\', { simplified } or { refused }.';
  }
  for (const [kind, entry] of Object.entries(verdicts)) {
    if (kind !== '*' && !KINDS.includes(kind)) {
      return `outputs.verdicts has "${kind}": the channels are ${KINDS.join(', ')}, and '*' for the others.`;
    }
    const simplified = entry && typeof entry === 'object' ? [].concat(entry.simplified ?? []) : [];
    const valid = entry === 'pass' || typeof entry?.refused === 'string' || (entry && typeof entry === 'object' && entry.simplified !== undefined
      && simplified.every((item) => typeof item === 'string' || (Array.isArray(item?.drops)) || (typeof item?.reason === 'string' && (typeof item.if === 'string' || Array.isArray(item.if)))));
    if (!valid) {
      return `outputs.verdicts.${kind} is 'pass', { refused: 'reason' } or { simplified: 'reason' | [reason, { if: 'attribute', reason }, { drops: ['attribute'] }] }, not ${JSON.stringify(entry)}.`;
    }
  }
  return null;
}
