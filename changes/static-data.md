### Added

- **`<static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>`: rows written in the page**, that any component reads with `table="gaps"`, in the dashboard and in every output (email, Teams, Slack, Google Chat, Excel, PNG). A `<script type="dashboard">` can now draw what it computed (a gap, a ranking, two answers joined), with no other query. `by` and `measure` name columns; the rows are shown as they are, never aggregated, and no filter applies to them. 1,000 rows at most. See [Rows of the page](https://unytics.io/bi-components/reference/components/#static-data).
- The validators (JavaScript and Python) check the rows and what the components ask of them: code `static-data`.
