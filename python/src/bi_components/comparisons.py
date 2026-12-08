"""The period a period is compared with, by a comparison method: one definition per method, the port of
src/connectors/comparisons.js. tests/fixtures/comparison_ranges.json holds cases both must give.

    from bi_components.comparisons import comparison_range

    comparison_range("yoy", ("2026-03-01", "2026-03-31"))       # ("2025-03-01", "2025-03-31")
    comparison_range("yoy_364", ("2026-03-02", "2026-03-08"))   # ("2025-03-03", "2025-03-09"): the same weekdays

The methods (`COMPARISON_METHODS`):

- `prev_period`: the period just before, of the same length: 1-31 March -> 29 January-28 February.
- `mom`: the same days a month before: 1-31 March -> 1-28 February.
- `yoy`: the same dates a year before, date for date: 1-31 March 2026 -> 1-31 March 2025.
- `yoy_364`: 364 days before, the same weekdays (the retail convention): Monday 2 March 2026 -> Monday 3 March 2025.

A day that does not exist in the month before (29, 30, 31) is compared with its last day: 29 February 2028 with
28 February 2027. The period compared with goes from the day its start moves back to, to the day its end moves back
to, and holds every day that moves into the period: 1-30 November compares with 1-31 October (31 October moves
onto 30 November); 29 February-31 March 2024 with 28 February-31 March 2023; 28 February-1 March 2025 with
28 February-1 March 2024, 29 February included.

An engine declares the methods it answers in its capabilities (`comparisons`). One with methods of its own (a
retail calendar) computes them itself: the components only send their names.
"""

from __future__ import annotations

import calendar
import datetime
from typing import Callable

__all__ = ["COMPARISON_METHODS", "add_months", "aligned_periods", "comparison_range", "period_before", "shift_of", "truncate"]

COMPARISON_METHODS = {
    "yoy": "Same period, a year before",
    "mom": "Same period, a month before",
    "prev_period": "The period just before",
    "yoy_364": "Same weekdays, 364 days before",
}

Shift = Callable[[datetime.date, int], datetime.date]


def add_months(day: datetime.date, months: int) -> datetime.date:
    """`day` moved by whole months, on the last day of the month when it has fewer days: 2024-02-29 plus a year is
    2025-02-28, as in DuckDB."""
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    return day.replace(year=year, month=month + 1, day=min(day.day, calendar.monthrange(year, month + 1)[1]))


def shift_of(method: str, days: int = 0) -> Shift:
    """How a day of the period compared with is moved onto the current period (`sign` 1), or back (`sign` -1).
    `days`: the length of the current period (prev_period)."""
    if method == "yoy":
        return lambda day, sign: add_months(day, 12 * sign)
    if method == "mom":
        return lambda day, sign: add_months(day, sign)
    if method == "yoy_364":
        return lambda day, sign: day + datetime.timedelta(days=364 * sign)
    if method == "prev_period":
        return lambda day, sign: day + datetime.timedelta(days=days * sign)
    raise ValueError(f"Unknown comparison method: {str(method)[:50]}")


def period_before(start: datetime.date, end: datetime.date, shift: Shift) -> tuple[datetime.date, datetime.date]:
    """The period compared with: the days the ends of [start, end] move back to, and every day that moves into it.
    Moving by months is not exact at the end of a month, so both ends are moved one day at a time."""
    one = datetime.timedelta(days=1)
    first, last = shift(start, -1), shift(end, -1)
    while shift(first, 1) < start:
        first += one
    while shift(first - one, 1) >= start:
        first -= one
    while shift(last, 1) > end:
        last -= one
    while shift(last + one, 1) <= end:
        last += one
    # And the days its ends move back to, date for date: 29 February 2024 compares from 28 February 2023, and
    # November with the whole of October
    back = (shift(start, -1), shift(end, -1))
    return (min(first, back[0]), max(last, back[1])) if first <= last else back


def comparison_range(method: str, period) -> tuple:
    """The period `period` (two days, as dates or "YYYY-MM-DD") is compared with, by `method`. The days come back
    as they were given: dates, or text."""
    as_text = isinstance(period[0], str)
    start, end = (datetime.date.fromisoformat(day) if isinstance(day, str) else day for day in period)
    first, last = period_before(start, end, shift_of(method, (end - start).days + 1))
    return (first.isoformat(), last.isoformat()) if as_text else (first, last)


def truncate(day: datetime.date, granularity: str | None) -> datetime.date:
    """The first day of the period of a day (weeks start on Monday, as in Cube and DuckDB)."""
    if granularity == "week":
        return day - datetime.timedelta(days=day.weekday())
    if granularity == "month":
        return day.replace(day=1)
    if granularity == "quarter":
        return day.replace(month=3 * ((day.month - 1) // 3) + 1, day=1)
    if granularity == "year":
        return day.replace(month=1, day=1)
    return day


def aligned_periods(method: str, granularity: str | None, days: int) -> bool:
    """Whether the periods of the period compared with, moved by the method, are periods of the current one: then
    an engine can group it at the same granularity. A month moved by a year is a month; a week moved by a year is
    not a week (it is, moved by 364 days)."""
    if granularity in (None, "day"):
        return True
    if method == "yoy":
        return granularity in ("month", "quarter", "year")
    if method == "mom":
        return granularity == "month"
    if method == "yoy_364":
        return granularity == "week"
    return granularity == "week" and days % 7 == 0
