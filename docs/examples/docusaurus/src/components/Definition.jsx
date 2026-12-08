// What a measure means, read from the file of measures that answers the figures of the page (measures.json):
// the definition on the page and the figures can never disagree. Read when the site is built: it is in the
// static HTML of the page, and in its search index.
import measures from '../../../data/measures.json';

const byName = (list, name) => list.find((item) => item.name === name);

// The SQL of a measure, with its filter (web_revenue: the revenue of the orders on the Web)
function sqlOf(measure) {
  return measure.filter ? `${measure.sql} filter (where ${measure.filter})` : measure.sql;
}

export default function Definition({ measure: name }) {
  const measure = byName(measures.measures, name);
  if (!measure) {
    throw new Error(`No measure "${name}" in measures.json`);
  }
  const parts = [...measure.sql.matchAll(/\{(\w+)\}/g)].map((match) => byName(measures.measures, match[1])).filter(Boolean);
  return (
    <dl className="definition">
      <dt>Name</dt>
      <dd><code>{measure.name}</code></dd>
      {measure.description && (<><dt>Meaning</dt><dd>{measure.description}</dd></>)}
      <dt>Computed as</dt>
      <dd>
        <code>{sqlOf(measure)}</code>
        {parts.length > 0 && (
          <ul>
            {parts.map((part) => <li key={part.name}><code>{part.name}</code>: <code>{sqlOf(part)}</code></li>)}
          </ul>
        )}
      </dd>
      <dt>Format</dt>
      <dd><code>{measure.format}</code></dd>
      {measure.synonyms && (<><dt>Also called</dt><dd>{measure.synonyms.join(', ')}</dd></>)}
      <dt>By</dt>
      <dd>{measures.dimensions.filter((dimension) => !dimension.sql).map((dimension) => dimension.label).join(', ')}, and time ({measures.time_column})</dd>
    </dl>
  );
}
