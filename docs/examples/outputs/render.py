"""The server side of the examples of the outputs: render the files of a page, as a delivery would, then stop.

The page is the dashboard of a conversation of the playground (outputs-complete, outputs-email...: the files of
docs/examples/server/data/, which record.py writes), or an HTML file of yours (--page). DuckDB answers its queries on the sample
orders, with the measures of the examples. Nothing is sent: a delivery (your scheduler) sends the files, with its own
secrets.

    pip install bi-components duckdb
    python docs/examples/outputs/render.py complete          # writes out/complete/: email.eml, teams.json...
    python docs/examples/outputs/render.py email --today 2026-12-01
    python docs/examples/outputs/render.py slack --page page.html   # your own page (the Code tab of the playground)
"""

import argparse
import json
from pathlib import Path

import duckdb
from bi_components import FileSystemArtifactStore, FileSystemConversationStore, load_measures, render_with_engine

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"
RECORDED = HERE.parent / "server" / "data"   # the recorded conversations of the playground and their artifacts

EXAMPLES = ("complete", "commentary", "email", "teams", "slack", "google-chat", "xlsx", "png")

parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
parser.add_argument("example", choices=EXAMPLES, help="the conversation outputs-<example> of the playground")
parser.add_argument("--page", help="an HTML file to render instead of the dashboard of the conversation")
parser.add_argument("--today", default="2026-12-01", help="the day the periods are computed from")
parser.add_argument("--out", default="out", help="the folder of the files")
args = parser.parse_args()

# The engine: the orders in DuckDB, read with the file of measures of the examples
connection = duckdb.connect()
connection.execute("create table orders as select * from read_csv_auto(?)", [str(DATA / "orders.csv")])
measures = json.loads((DATA / "measures.json").read_text(encoding="utf-8"))
engine = load_measures({**measures, "table": "orders"}).duckdb(connection)

# The dashboard as the playground saved it: the renderer reads its output tags (a source-table tag, in a page of
# yours, is for the browser: not used here)
def saved_dashboard(example: str) -> str:
    """The HTML of the last artifact of the conversation outputs-<example>."""
    conversation = FileSystemConversationStore(RECORDED / "conversations").get(f"outputs-{example}")
    link = conversation.artifacts[-1]
    return FileSystemArtifactStore(RECORDED / "artifacts").get(link["id"], link["version"]).html


html = Path(args.page).read_text(encoding="utf-8") if args.page else saved_dashboard(args.example)
# rights: what the recipients of the delivery may see, as for a viewer of the page ({} : everything)
result = render_with_engine(html, engine, rights={}, today=args.today, frozen_by="examples/outputs/render.py")
for message in result.messages:
    print(f"{message['level']}: {message['message']}")
folder = Path(args.out) / args.example
result.write(folder)
print(f"{len(result.files)} files in {folder}: {', '.join(file.name for file in result.files)}")
