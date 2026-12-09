// A conversation between a person and the agent, written down: there is no model in this page. The page plays it
// one step at a time: the message of the person, then the answer of the agent, and so on.
//
// Most answers stay in the thread: some text, a key figure, a chart or a table. They cite the results of query_data
// by their identifier (table="q_..."), and their `by` and `measure` name columns of that result, which is already
// aggregated: nothing is aggregated again. `needs` names the queries the agent runs (QUERIES); a result already in
// the conversation is cited again, with no new query. `ids` maps the name of a query to its identifier. The
// figures of the thread stay as they were computed: the question named a period, the answer keeps it.
//
// A dashboard (an artifact) is made only when the person asks for one. Then the model writes a new page: nothing is
// copied from the thread. It is written with the named measures of the engine first (measure="revenue"): no SQL
// to check, and the engine applies the period and the filters of the page. The period the question named is the
// default value of a <period-filter>, never a value in SQL: the viewer changes it, and the figures stay current.
// A <source-view> only for what the measures cannot say; here, in version 2, the share of each store in the
// revenue of its region (a window over the region, computed before the filters of the page). The server checks
// its SQL when the Host saves the page, and again at each run. As in the playground, the page has no CSS: its tags in reading
// order, which the layout of the frame puts in cards. A request to change it gives a new version of the same
// artifact. `sql(name)` is the SQL the agent wrote, which the simulated server knows.

const DASHBOARD_TITLE = 'Sales by region and store';
const NOVEMBER = ['2026-11-01', '2026-11-30'];

// What the agent asks query_data: the named measures of the engine first, SQL for what they do not have (the
// basket of a year ago, store by store)
export const QUERIES = (sql) => ({
  total: { metrics: ['revenue', 'tickets', 'basket'], date_range: NOVEMBER },
  regions: { metrics: ['revenue', 'tickets', 'basket'], dimensions: ['region'], date_range: NOVEMBER, sort_by: 'revenue' },
  north_stores: { sql: sql('north_stores') },
});

// The filters and key figures of the dashboard, the same in its two versions. The period the person asked about is
// the default of the period filter.
const HEAD = `<h1>${DASHBOARD_TITLE}</h1>
<period-filter default="${NOVEMBER.join(', ')}" presets="all"></period-filter>
<value-filter dimension="region" label="Region"></value-filter>
<bi-row>
  <score-card measure="revenue"></score-card>
  <score-card measure="tickets"></score-card>
  <score-card measure="basket"></score-card>
</bi-row>
<bar-chart measure="revenue" by="region" title="Revenue by region" height="240px"></bar-chart>
<data-table measure="revenue,tickets,basket" by="region" title="Regions"></data-table>`;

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
      outline: 'the agent writes a dashboard of named measures; the Host saves it and adds a card',
      needs: [],
      reply: () => '<p>Here is a dashboard of the sales by region. It opens on November 2026, and you can choose another period or a region. It keeps no figures: it runs its queries each time it is opened.</p>',
      artifact: {
        title: DASHBOARD_TITLE,
        html: () => `
${HEAD}
`,
      },
    },
    {
      user: 'Change it: add the stores, with their basket against a year ago and their share of their region',
      outline: 'the agent writes version 2 of the same dashboard',
      needs: [],
      reply: () => '<p>Done: version 2 adds the twelve stores, with their basket and its change against the same period a year earlier, and the share of each store in the revenue of its region. Choose North in the Region filter to see its three stores. Version 1 stays available from its card.</p>',
      artifact: {
        title: DASHBOARD_TITLE,
        // The share of a region needs the total of the region next to each store: a window, which no measure gives.
        // The view has no period: the period filter of the page applies to its column `date`.
        html: (sql) => `
<source-view name="region_share" date-column="date" refresh="1h">
${sql('region_share')}
</source-view>
${HEAD}
<data-table measure="revenue,basket" by="store" compare="year" title="Stores, against a year earlier"></data-table>
<bar-chart table="region_share" by="store" measure="sum(revenue) / sum(region_revenue) as share_of_region" format="pct" sort-by="share_of_region desc" title="Share of each store in the revenue of its region" height="260px"></bar-chart>
`,
      },
    },
  ],
};
