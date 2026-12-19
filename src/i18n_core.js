// The texts of the interface: msg, setMessages, and the texts of the modules a Host loads too (format.js, export.js,
// the connectors). src/i18n.js adds those of the components to the same dictionary, MESSAGES: a Host loads no
// component, and stays small. How a language is chosen and how an app gives its own texts: src/i18n.js.

// {name} in a text is replaced by the parameter of that name
export const MESSAGES = {
  en: {
    // An answer of another contract than the one of this library, or of none (dashboard.js)
    'error.contract': 'The engine answered contract {got}, this page reads contract {contract}: update the engine or the version of BI Components on the page.',
    'dashboard.title': 'Dashboard',
    'chart.comparison': 'Previous period',
    'variation.points': 'pts',
    'grain.day': 'Day',
    'grain.week': 'Week',
    'grain.month': 'Month',
    'grain.quarter': 'Quarter',
    'grain.year': 'Year',
    'output.change': 'Change',
  },
  fr: {
    'error.contract': 'Le moteur a répondu le contrat {got}, cette page lit le contrat {contract} : mettez à jour le moteur ou la version de BI Components de la page.',
    'dashboard.title': 'Tableau de bord',
    'chart.comparison': 'Période précédente',
    'variation.points': 'pts',
    'grain.day': 'Jour',
    'grain.week': 'Semaine',
    'grain.month': 'Mois',
    'grain.quarter': 'Trimestre',
    'grain.year': 'Année',
    'output.change': 'Variation',
  },
};

// The texts an app adds with setMessages: language -> { key: text }
const added = {};

// The event setMessages sends to the page: the components drawn already write their texts again
export const MESSAGES_EVENT = 'bic-messages';

// Adds or replaces texts of a language: setMessages('fr', { 'table.search': 'Chercher' }). A new language
// ('de') needs only the keys it changes: the others are in English. Components already drawn write theirs again.
export function setMessages(lang, messages) {
  const key = normalize(lang);
  if (!key || !messages || typeof messages !== 'object') {
    throw new TypeError('setMessages(lang, messages): a language such as "fr", and an object of texts');
  }
  added[key] = { ...added[key], ...Object.fromEntries(Object.entries(messages).filter(([, text]) => typeof text === 'string')) };
  const doc = globalThis.document;
  if (doc?.dispatchEvent && typeof CustomEvent === 'function') {
    doc.dispatchEvent(new CustomEvent(MESSAGES_EVENT, { detail: { lang: key } }));
  }
}

const normalize = (lang) => String(lang ?? '').trim().toLowerCase().replace(/_/g, '-');

// "fr-CA" -> ["fr-ca", "fr", "en"]
function chain(lang) {
  const parts = normalize(lang).split('-').filter(Boolean);
  const languages = parts.map((_, index) => parts.slice(0, parts.length - index).join('-'));
  return Array.from(new Set([...languages, 'en']));
}

// The texts given by the Host or the page, in `variables.messages`: { fr: { key: text } }
function givenMessages(lang) {
  const given = globalThis.dashboard?.variables?.messages;
  if (!given || typeof given !== 'object') {
    return undefined;
  }
  const found = Object.keys(given).find((name) => normalize(name) === lang);
  return found && given[found] && typeof given[found] === 'object' ? given[found] : undefined;
}

// The language of an element: its `lang`, or the one of a parent, or of the page; English when none says
export function languageOf(element) {
  const own = element?.closest?.('[lang]')?.getAttribute('lang');
  const page = globalThis.document?.documentElement?.lang;
  return (own || page || 'en').trim() || 'en';
}

// The locale of the numbers and the dates of an element: `variables.locale`, else its language
export function localeOf(element) {
  const locale = globalThis.dashboard?.variables?.locale;
  return typeof locale === 'string' && locale ? locale : languageOf(element);
}

// The text of `key` in `lang` (a language, "fr-CA", or an element), its {params} replaced. The key itself when
// no language has it.
export function msg(key, params = {}, lang) {
  const language = typeof lang === 'string' ? lang : languageOf(lang);
  let text;
  for (const candidate of chain(language)) {
    for (const source of [givenMessages(candidate), added[candidate], MESSAGES[candidate]]) {
      if (typeof source?.[key] === 'string') {
        text = source[key];
        break;
      }
    }
    if (text !== undefined) {
      break;
    }
  }
  return (text ?? key).replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined || params[name] === null ? whole : String(params[name])));
}
