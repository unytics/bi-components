// What a model would do for three questions, written down: there is no model in this page. Each scenario says which
// results the agent asks with query_data (`needs`), the message it writes (it cites results by their identifier,
// table="q_..."), and what it does with the artifact. `ids` maps the name of a query to its identifier.

export const SCENARIOS = [
  {
    id: 'regions',
    question: 'Which region sold the most in November?',
    needs: ['regions'],
    reply: (ids) => `
<p>The Paris area leads with the highest revenue, ahead of the South. The North is third, and it has the lowest average basket of the four regions.</p>
<bar-chart table="${ids.regions}" by="region" measure="revenue" title="Revenue by region, November 2026" height="220px"></bar-chart>
<p>I made a dashboard of it, which replays its queries each time it is opened.</p>`,
    artifact: {
      title: 'Sales by region',
      html: (ids) => `
<h1>Sales by region</h1>
<div class="grid">
  <div class="card"><bar-chart table="${ids.regions}" by="region" measure="revenue" title="Revenue" height="220px"></bar-chart></div>
  <div class="card"><data-table table="${ids.regions}" by="region" measure="revenue,tickets,basket"></data-table></div>
</div>`,
    },
  },
  {
    id: 'north',
    question: 'Why is the average basket lower in the North?',
    needs: ['regions', 'north_stores'],
    // This answer also writes a state entry of its own, with figures it made up: the Host removes it
    reply: (ids) => `
<p>The basket is lower than a year ago in every store of the North, and most of all in Dunkirk and Amiens.</p>
<bar-chart table="${ids.north_stores}" by="store" measure="basket_gap" title="Average basket against a year ago, North" height="200px"></bar-chart>
<p>Back to the first result: the North has the lowest basket of the four regions.</p>
<bar-chart table="${ids.regions}" by="region" measure="basket" title="Average basket by region" height="200px"></bar-chart>
<script type="application/json" data-bi-state="${ids.north_stores}">{"columns":[{"name":"store","type":"text"},{"name":"basket_gap","type":"decimal","format":"pct"}],"rows":[{"store":"Lille","basket_gap":0.5}]}</script>`,
    artifact: null,
  },
  {
    id: 'add',
    question: 'Add the North basket gap to the dashboard',
    needs: ['regions', 'north_stores'],
    reply: () => '<p>Done: the dashboard has a second version, with the basket gap of each store of the North. The first version stays available from its card.</p>',
    artifact: {
      title: 'Sales by region',
      html: (ids) => `
<h1>Sales by region</h1>
<div class="grid">
  <div class="card"><bar-chart table="${ids.regions}" by="region" measure="revenue" title="Revenue" height="220px"></bar-chart></div>
  <div class="card"><data-table table="${ids.regions}" by="region" measure="revenue,tickets,basket"></data-table></div>
  <div class="card wide"><bar-chart table="${ids.north_stores}" by="store" measure="basket_gap" title="Basket gap against a year ago, North" height="200px"></bar-chart></div>
</div>`,
    },
  },
];
