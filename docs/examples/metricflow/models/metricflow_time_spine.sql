-- One row per day: MetricFlow needs a time spine (https://docs.getdbt.com/docs/build/metricflow-time-spine).
-- The metrics of the examples never join it; it covers the years of the data.
select cast(range as date) as date_day
from range(date '2024-01-01', date '2028-01-01', interval 1 day)
