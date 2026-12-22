### Added

- **`<static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>`: rows written in the page**, that any component reads with `table="gaps"`, in the dashboard and in every output (email, Teams, Slack, Google Chat, Excel, PNG). A `<script type="dashboard">` can now draw what it computed (a gap, a ranking, two answers joined), with no other query. `by` and `measure` name columns; the rows are shown as they are, never aggregated, and no filter applies to them. 1,000 rows at most. See [Rows of the page](https://unytics.io/bi-components/reference/components/#static-data).
- The validators (JavaScript and Python) check the rows and what the components ask of them: code `static-data`.
- Playground: [Why did revenue move?](https://unytics.io/bi-components/examples/playground/chat/outputs-script), a dashboard and its email, Teams card and Slack message with one script. It splits the change of revenue into its causes, asks the next question on the channel that explains it, writes the conclusion and the subject of the email, and lists the countries that fall only when there are some.

### Fixed

- A component asked to read its data again (`dashboard.refresh()`, new rows) and given a new attribute at the same moment, a title for instance, kept its data of before.
- With the tabs of the outputs, a script that changes an attribute of an output (`subject`, `title`) brought back the first tab: the open tab stays open.
