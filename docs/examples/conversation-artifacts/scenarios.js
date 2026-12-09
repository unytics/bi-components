// A conversation between a person and the agent, written down: there is no model in this page. The page plays it
// one step at a time: the message of the person, then the answer of the agent, and so on.
//
// Most answers stay in the thread: some text, a key figure, a chart or a table. They cite the results of query_data
// by their identifier (table="q_..."), and their `by` and `measure` name columns of that result, which is already
// aggregated: nothing is aggregated again. `needs` names the queries the agent runs; a result already in the
// conversation is cited again, with no new query. `ids` maps the name of a query to its identifier.
//
// A dashboard (an artifact) is made only when the person asks for one. Then the model writes a new page: nothing is
// copied from the thread. Its data are <source-view name="..."> with the SQL of the model, which the server checks
// and signs when the Host saves the page. A request to change it gives a new version of the same artifact.
// `sql(name)` is the SQL the agent wrote for query_data.

const DASHBOARD_TITLE = 'Sales, November 2026';

export const CONVERSATION = {
  title: 'Sales, November 2026',
  turns: [
    {
      user: 'How much did we sell in November?',
      outline: 'one query_data, then a key figure',
      needs: ['total'],
      reply: (ids) => `
<p>€1.69 million in November 2026, across the four regions, for almost 25,000 tickets.</p>
<score-card table="${ids.total}" measure="revenue" title="Revenue, November 2026"></score-card>`,
    },
    {
      user: 'Which region sold the most?',
      outline: 'one query_data, then a chart',
      needs: ['regions'],
      reply: (ids) => `
<p>The Paris area leads, ahead of the South. The North comes last, and it also has the lowest average basket.</p>
<bar-chart table="${ids.regions}" by="region" measure="revenue" title="Revenue by region, November 2026" height="220px"></bar-chart>`,
    },
    {
      user: 'Why is the average basket lower in the North?',
      outline: 'one query_data, a table, and a chart of the previous result',
      needs: ['north_stores', 'regions'],
      // A table of a new result, a chart of a result already in the thread (no new query). This answer also writes a
      // state entry of its own, with figures it made up: the Host removes it
      reply: (ids) => `
<p>The basket is lower than a year ago in every store of the North, and most of all in Dunkirk and Lille.</p>
<data-table table="${ids.north_stores}" by="store" measure="basket,basket_ref,basket_gap"></data-table>
<p>Back to the previous result: the North has the lowest basket of the four regions.</p>
<bar-chart table="${ids.regions}" by="region" measure="basket" title="Average basket by region" height="200px"></bar-chart>
<script type="application/json" data-bi-state="${ids.north_stores}">{"columns":[{"name":"store","type":"text"},{"name":"basket_gap","type":"decimal","format":"pct"}],"rows":[{"store":"Lille","basket_gap":0.5}]}</script>`,
    },
    {
      user: 'Make a dashboard of this',
      outline: 'the agent writes a dashboard; the Host saves it and adds a card',
      needs: [],
      reply: () => '<p>Here is a dashboard of the sales of November. It keeps no figures: it runs its queries each time it is opened.</p>',
      artifact: {
        title: DASHBOARD_TITLE,
        html: (sql) => `
<source-view name="total" refresh="1h">
${sql('total')}
</source-view>
<source-view name="regions" refresh="1h">
${sql('regions')}
</source-view>
<h1>${DASHBOARD_TITLE}</h1>
<div class="grid">
  <div class="card"><score-card table="total" measure="revenue" title="Revenue"></score-card></div>
  <div class="card"><score-card table="total" measure="basket" title="Average basket"></score-card></div>
</div>
<div class="grid">
  <div class="card"><bar-chart table="regions" by="region" measure="revenue" title="Revenue by region" height="220px"></bar-chart></div>
  <div class="card"><data-table table="regions" by="region" measure="revenue,tickets,basket"></data-table></div>
</div>
`,
      },
    },
    {
      user: 'Change it: add the basket gap of the North stores',
      outline: 'the agent writes version 2 of the same dashboard',
      needs: [],
      reply: () => '<p>Done: version 2 adds the basket gap of each store of the North against a year ago. Version 1 stays available from its card.</p>',
      artifact: {
        title: DASHBOARD_TITLE,
        html: (sql) => `
<source-view name="total" refresh="1h">
${sql('total')}
</source-view>
<source-view name="regions" refresh="1h">
${sql('regions')}
</source-view>
<source-view name="north_stores" refresh="1h">
${sql('north_stores')}
</source-view>
<h1>${DASHBOARD_TITLE}</h1>
<div class="grid">
  <div class="card"><score-card table="total" measure="revenue" title="Revenue"></score-card></div>
  <div class="card"><score-card table="total" measure="basket" title="Average basket"></score-card></div>
</div>
<div class="grid">
  <div class="card"><bar-chart table="regions" by="region" measure="revenue" title="Revenue by region" height="220px"></bar-chart></div>
  <div class="card"><data-table table="regions" by="region" measure="revenue,tickets,basket"></data-table></div>
  <div class="card wide"><bar-chart table="north_stores" by="store" measure="basket_gap" title="Basket gap against a year ago, North" height="200px"></bar-chart></div>
</div>
`,
      },
    },
  ],
};
