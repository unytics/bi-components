"""The server side of the examples of the outputs: render the files of a page, as a delivery would, then stop.

The page is one of docs/examples/outputs/*/index.html; DuckDB answers its queries on the sample orders, with the
measures of the examples. Nothing is sent: a delivery (your scheduler) sends the files, with its own secrets.

    pip install bi-components duckdb
    python docs/examples/outputs/render.py complete          # writes out/complete/: email.eml, teams.json...
    python docs/examples/outputs/render.py email --today 2026-12-01
"""

import argparse
import json
from pathlib import Path

import duckdb
from bi_components import load_measures, render_with_engine

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"

parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
parser.add_argument("example", choices=sorted(path.parent.name for path in HERE.glob("*/index.html")))
parser.add_argument("--today", default="2026-12-01", help="the day the periods are computed from")
parser.add_argument("--out", default="out", help="the folder of the files")
args = parser.parse_args()

# The engine: the orders in DuckDB, read with the file of measures of the examples
connection = duckdb.connect()
connection.execute("create table orders as select * from read_csv_auto(?)", [str(DATA / "orders.csv")])
measures = json.loads((DATA / "measures.json").read_text(encoding="utf-8"))
engine = load_measures({**measures, "table": "orders"}).duckdb(connection)

# The page as it is: the renderer reads its output tags; its source-table tag is for the browser, not used here
html = (HERE / args.example / "index.html").read_text(encoding="utf-8")
# rights: what the recipients of the delivery may see, as for a viewer of the page ({} : everything)
result = render_with_engine(html, engine, rights={}, today=args.today, frozen_by="examples/outputs/render.py")
for message in result.messages:
    print(f"{message['level']}: {message['message']}")
folder = Path(args.out) / args.example
result.write(folder)
print(f"{len(result.files)} files in {folder}: {', '.join(file.name for file in result.files)}")
