---
name: pareto-analysis
description: "Find the few items that make most of a measure (the 80/20 rule): which countries, categories, channels, or pairs of them, make 80% of revenue, orders or units. Use it for questions on where sales come from, concentration, or where to focus."
---

# Pareto analysis

The question behind it: where should we focus? Answer with how many items make 80% of the total, and which ones.

## Steps

1. Choose the **measure**: `revenue` by default; `orders` or `units` when the question counts sales; `net_revenue` when it speaks of discounts. Choose the **period**: the last 12 whole months by default. Say both in the answer.
2. Choose the **items**: the dimension the question names (`country`, `category` or `channel`); otherwise the pairs `country` and `category`, 20 items, the finest grain that still reads.
3. Read the items, the largest first: query_data with the measure, `by` the dimensions, the period, and `sort` "revenue desc" (the measure chosen). Its totals give the whole.
4. Compute the **cumulative share** of each item, in that order: its value and those above it, divided by the total. query_data shows 20 rows: keep to 20 items or fewer, or, when the engine takes `sql` (bi_components_reference says so), ask it in one SELECT on `orders` grouped by the dimensions, with `sum(revenue) / sum(sum(revenue)) over ()` as the share and `sum(sum(revenue)) over (order by sum(revenue) desc) / sum(sum(revenue)) over ()` as the cumulative share.
5. Find the **cut**: the first item whose cumulative share reaches 80%. Count the items up to it, and what part of all the items they are.

## Answer

- One sentence with the finding: "6 of the 20 country and category pairs, 30% of them, make 80% of revenue", then the top 3 with their share.
- One sentence on the tail: what the last half of the items make together.
- Draw it with show_dashboard: a `bar-chart` of the measure by the items, sorted by the measure (horizontal when the labels are long), and a `data-table` with the measure, the share and the cumulative share.
- When 80% needs more than 60% of the items, say it plainly: the measure is spread out, there is no small group to focus on.

## Care

- Write only the figures of query_data: never estimate a share.
- The total is that of the viewer's rights: say "of the revenue you can see" when some countries are not theirs.
- A tie at the cut: name both items.
