-- The orders of the examples, with the discount column the playground derives
-- (docs/examples/playground/core/semantic_engine.py):
-- the same SQL, so that every engine reads the same rows. dbt runs from this folder.
select *, round(revenue * case
    when channel = 'Marketplace' then 0.05
    when channel = 'Web' and customer_type = 'Returning' then 0.10
    else 0 end, 2) as discount
from read_csv('../data/orders.csv', header = true)
