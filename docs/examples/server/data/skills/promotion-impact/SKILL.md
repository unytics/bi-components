---
name: promotion-impact
description: "Measure what a promotion brought, such as Black Friday or a sale weekend: the extra orders and revenue against a baseline of the weeks before, what the discounts cost, and which channels carried it. Use it for questions such as whether a promotion worked."
---

# Promotion impact

The question behind it: was the promotion worth its discounts?

## Steps

1. Fix the **promotion days** (Black Friday: from the Friday to the Monday after) and a **baseline**: the same weekdays of the 4 weeks before.
2. Read `orders`, `revenue`, `net_revenue` and `discount_rate` with query_data, `time` "day", from the first day of the baseline to the last day of the promotion.
3. Compute the **uplift**: the promotion days against the average of their baseline days, in orders and in net revenue, in value and in %.
4. Compute the **cost**: the discounts of the promotion days (`revenue` minus `net_revenue`), against the uplift of net revenue.
5. Split it **by channel**: query_data by `channel` on the promotion days and on the baseline. Which channel carried the uplift?
6. Look at the **week after**: fewer orders than usual means part of the promotion only moved sales earlier.

## Answer

- One sentence: the uplift in orders and net revenue, in %, and what the discounts cost.
- One sentence on the channels, and one on the week after.
- Draw it with show_dashboard: a `line-chart` of orders by day over the baseline and the promotion, and a `bar-chart` of the uplift by channel.

## Care

- Compare the same weekdays: the promotion starts on a Friday, the baseline too.
- Use `net_revenue` for what the promotion brought: `revenue` is before discounts.
