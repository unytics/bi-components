"""The commands of the Python package:

    python -m bi_components measures measures.yaml           # checks the file, prints the text for a model
    python -m bi_components measures measures.yaml --json    # checks the file, prints it as JSON
    python -m bi_components render plan page.html --today 2026-12-14 > plan.json
    python -m bi_components render page.html --answers answers.json --out outputs/
    python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv

The JSON is what `npx bi-components validate --measures` and `src/measures.js` read: JavaScript reads no YAML.
`chat` serves the chat kit on your data (bi_components/chat.py, `pip install "bi-components[chat]"`).
`render` is `bi-components render` of the npm package, run by the renderer of this package (no Node needed with a
wheel of your platform): the same arguments, the same files, the same exit codes.
Exit code: 0 when the file is accepted, 1 when it is refused, 2 for a wrong usage.
"""

from __future__ import annotations

import json
import sys

from .errors import MeasuresError
from .measures import Measures

USAGE = """Usage: python -m bi_components measures <file.yaml | file.json> [--json]
       python -m bi_components render plan <file.html> [--today YYYY-MM-DD] [--timezone zone] [--output id|kind ...]
       python -m bi_components render <file.html> --answers answers.json [--out dir] [options]
       python -m bi_components chat [--model module:function] [--measures file.yaml] [--data file.csv] [options]

measures: checks a file of measures and prints the text a model reads, or with --json the file as JSON.
render: the outputs of a dashboard (python -m bi_components render --help).
chat: the chat kit on your data, served (python -m bi_components chat --help)."""


def _render_command(argv: list[str]) -> int:
    """`render`: the arguments go to the renderer as they are; its output and exit code are this command's."""
    import subprocess

    from .errors import RenderError
    from .outputs._api import _renderer_command

    try:
        command = _renderer_command()
    except RenderError as error:
        print(error, file=sys.stderr)
        return 1
    return subprocess.run([*command, *argv], check=False).returncode


def main(argv: list[str]) -> int:
    if argv[:1] == ["render"]:
        return _render_command(argv[1:])
    if argv[:1] == ["chat"]:
        try:
            from .chat import _main as chat_main
        except ImportError as error:
            print(error, file=sys.stderr)
            return 1
        return chat_main(argv[1:])
    if any(arg in ("-h", "--help") for arg in argv):
        print(USAGE)
        return 0
    if argv[:1] != ["measures"]:
        print(f"{'Unknown command: ' + argv[0] if argv else 'Which command?'}\n\n{USAGE}", file=sys.stderr)
        return 2
    files = [arg for arg in argv[1:] if arg != "--json"]
    unknown = [arg for arg in files if arg.startswith("--")]
    if unknown or len(files) != 1:
        print(f"{'Unknown option: ' + unknown[0] if unknown else 'One file at a time'}\n\n{USAGE}", file=sys.stderr)
        return 2
    try:
        measures = Measures.load(files[0])
    except (OSError, ImportError, ValueError) as error:  # a MeasuresError lists every problem
        print(error if isinstance(error, (MeasuresError, ImportError)) else f"Cannot read {files[0]}: {error}", file=sys.stderr)
        return 1
    print(json.dumps(measures.to_dict(), indent=2, ensure_ascii=False) if "--json" in argv else measures.prompt_text())
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
