# Data from any API

[Source on GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/conference-proposals.md) · [Guide](../reference/components.md#source-table)

Any API that answers JSON, read by the page itself: no engine, no backend. The rows go into DuckDB-WASM, in the browser, and the components query them there. Without an engine there are no certified measures and no rights per viewer: anyone who opens the page gets every row the API answers. So use this for public or demo data.

Two APIs here: conference proposals on `unytics.io`, then GitHub stars from `api.github.com`.

## Conference proposals

Proposals sent to the conference <strong><bi-value table="proposals" measure="conference_name"></bi-value></strong>, read from an API that answers nested JSON. A `<source-view>` makes it flat with SQL, and a `<bar-chart-grid>` shows one chart per dimension: click a bar to filter the others.


<style>
.md-typeset .grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
}
</style>

<source-table
    name="_proposals"
    url="https://unytics.io/api_integrations/conference_hall/forward-data/"
    columns="name as conference_name, unnest(proposals) as proposal">
</source-table>

<source-view name="proposals" style="display: none">
    select
        conference_name,
        proposal.id,
        coalesce(proposal.level, 'NA') as level,
        proposal.deliberationStatus as deliberation_status,
        proposal.deliberationStatus as status,
        proposal.confirmationStatus as confirmation_status,
        proposal.publicationStatus as publication_status,
        coalesce(unnest(proposal.categories), 'NA') as category,
        unnest(proposal.tags)::VARCHAR as tag,
        split_part(coalesce(unnest(proposal.formats), 'NA'), ' — (', 1) as format,
        coalesce(unnest(proposal.languages), 'NA') as language,
        unnest(proposal.speakers).name as speaker_id,
        coalesce(unnest(proposal.speakers).company, 'NA') as speaker_company,
        coalesce(unnest(proposal.speakers).location, 'NA') as speaker_location,
        proposal.review.average as review_average,
    from _proposals
</source-view>


<div class="grid cards" markdown>

-   <score-card
      title="Nb Proposals"
      table="proposals"
      measure="count(distinct id)"
      format='#,##0'>
    </score-card>

-   <score-card
      title="Nb Speakers"
      table="proposals"
      measure="count(distinct speaker_id)"
      format='#,##0'>
    </score-card>

-   <score-card
      title="Nb Companies"
      table="proposals"
      measure="count(distinct speaker_company)"
      format='#,##0'>
    </score-card>

</div>


<bar-chart-grid
    table="proposals"
    measure="count(distinct id)"
    by="status, level, category, format, language, speaker_location, speaker_company"
    limit="10"
    horizontal>
</bar-chart-grid>


## GitHub stars

The stars history of any public GitHub repository, read from the API of GitHub by the page itself: no server, no token. Here the page does not give a `url`: a script fetches the rows, gives them to the `<source-table>`, and calls `load(true)`. Every component of the table is refreshed.

<div style="display: flex">
    <input id="repo_input" placeholder="unytics/bigfunctions" value="unytics/bigfunctions" style="border: 1px #c2f0f0 solid; font-size: 0.8rem; padding: 0.5rem; line-height: 1.6;"></input>
    <button id="submit_button" class="md-button md-button--primary">Get Stars</button>
</div>
<p id="stars_message" role="status"></p>

<source-table name="stars_history"></source-table>

<score-card
    table="stars_history"
    title="Nb Stars"
    measure="max(nb_stars)">
</score-card>

<line-chart
    table="stars_history"
    by="date"
    measure="nb_stars"
    sort-by="date">
</line-chart>

[`github-stars.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/github-stars.js) asks GitHub for the number of stars today, then for the stars gained per week (`/stargazers/history`, 30 weeks a page), back to the first star only: a browser without sign-in has 60 requests per hour, and the page says so when they are used.

``` html
<source-table name="stars_history"></source-table>

<script type="module">
  import { starHistory } from './github-stars.js';
  const table = document.querySelector('source-table[name="stars_history"]');
  // [{"date": "2022-09-21", "nb_stars": 30}, ...], the last one today
  table.data = await starHistory('unytics/bigfunctions');
  await table.load(true);
</script>
```


<script type="module">

import { starHistory } from '../github-stars.js';

const source_table = document.querySelector('source-table[name="stars_history"]');
const repo_input = document.getElementById("repo_input");
const submit_button = document.getElementById("submit_button");
const message = document.getElementById("stars_message");

const load_data = async () => {
    const repo = repo_input.value.trim();
    if (!repo) {
        return;
    }
    message.textContent = '';
    try {
        source_table.data = await starHistory(repo);
    } catch (error) {
        message.textContent = error.message;
        return;
    }
    await source_table.load(true);
}

submit_button.onclick = load_data;
repo_input.addEventListener("keyup", ({key}) => {
    if (key === "Enter") {
        load_data();
    }
});

customElements.whenDefined('source-table').then(load_data);

</script>


<script type="module" src="../../src/bi-components.js"></script>
