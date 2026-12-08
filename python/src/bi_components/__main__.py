"""The command of the Python package. One command for now:

    python -m bi_components measures measures.yaml           # checks the file, prints the text for a model
    python -m bi_components measures measures.yaml --json    # checks the file, prints it as JSON

The JSON is what `npx bi-components validate --measures` and `src/measures.js` read: JavaScript reads no YAML.
Exit code: 0 when the file is accepted, 1 when it is refused, 2 for a wrong usage.
"""

from __future__ import annotations

import json
import sys

from .measures import MeasuresError, load_measures

USAGE = """Usage: python -m bi_components measures <file.yaml | file.json> [--json]

Checks a file of measures and prints the text a model reads, or with --json the file as JSON."""


def main(argv: list[str]) -> int:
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
        model = load_measures(files[0])
    except (OSError, ImportError, ValueError) as error:  # a MeasuresError lists every problem
        print(error if isinstance(error, (MeasuresError, ImportError)) else f"Cannot read {files[0]}: {error}", file=sys.stderr)
        return 1
    print(json.dumps(model.to_json(), indent=2, ensure_ascii=False) if "--json" in argv else model.prompt_text())
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
