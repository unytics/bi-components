---
name: period-over-period
description: "Explain why a measure changed between two periods (a month against the same month last year, a week against the week before): split the change into volume and value, then by channel, country and category, and find when it happened. Use it for questions such as why revenue dropped or grew."
---

# Period over period: explain a change

The question behind it: what explains the change? Answer with the size of the change, then the one or two things that make most of it.

## Steps

1. Fix the **two periods**, of the same length: the period asked, and the one it is compared with: the same period a year before by default, which leaves the season out. Write both with their dates.
2. Read the **change** of the totals: query_data with `revenue`, `orders` and `avg_order_value`, the period asked and `compare` ("year" by default). Each measure comes with its value before and its change, computed by the engine (`revenue_prev`, `revenue_variation`): cite them as they are. Revenue is orders times the average order value: say which of the two moved most, **volume** (orders) or **value** (the average order).
3. Split the change by **one dimension at a time**: `channel`, then `country`, then `category`. For each, query_data by that dimension with the same `compare`: each value has its change (`revenue_variation`), and its gap (`revenue` minus `revenue_prev`) against the gap of the totals gives its share of the whole change.
4. Keep the dimension where the change is **most concentrated**: one or two values make most of it. That is the explanation. When every value moves alike, the change is general: say so.
5. Find **when** it happened, on the value that drives it only: query_data with `time` "week" (or "day" for a short period), filtered on that value, with the same `compare`.

## Answer

- The first sentence: the change, in value and in %, between the two periods named with their dates.
- Then the driver, with its figures: "the Web channel makes most of the drop: its orders fell from 8 to 21 September", and what stayed stable.
- Draw it with show_dashboard: a `bar-chart` of the measure by the driving dimension for both periods, and a `line-chart` by week of the driver.
- End with what to check next, in one sentence, when the data cannot say why (an incident, a price, a promotion).

## Care

- Never compare two results of query_data yourself: `compare` gives the engine's change, which may follow rules of its own (the same weekdays, the same stores).
- A value present in one period only (a new country) is named apart: its share of the change is all of it.
