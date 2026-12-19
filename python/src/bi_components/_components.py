"""Components defined outside the library (`BIComponents.define`), for the package, without Node.

    bi-components manifest --components components/index.js > components.json

writes what the package reads of them (docs/reference/define.md):

    {"contract": 2, "library_version": "1.27.0",
     "tags": {"acme-gauge": {"kind", "summary", "example", "requires", "attributes"}},
     "components": {"acme-gauge": {"level", "verdicts", "shape", "block", "parts", "problems"}}}

`tags` is the entry of each tag in the manifest (the validator and the reference of a model read it), `components`
what the outputs do with it (outputs/_kinds.py), as `bi-components.manifest.json` writes both for the library. The
file is saved and read again later: it carries `contract`, and one of another contract, or of none, is refused.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .contract import CONTRACT

COMPONENT_KEYS = ("level", "verdicts", "shape", "block", "parts", "problems")


def read_components(source: Any) -> dict:
    """The file of `bi-components manifest --components`: its path, its text or the dict it holds, checked.
    Raises ValueError, with what to do, for a file of another contract or of another shape."""
    if isinstance(source, Path) or (isinstance(source, str) and not source.lstrip().startswith("{")):
        path = Path(source)
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise ValueError(f"components={str(source)!r}: cannot read it as JSON ({error}). Write it with: bi-components manifest --components file.mjs > components.json") from None
    elif isinstance(source, str):
        data = json.loads(source)
    else:
        data = source
    if not isinstance(data, dict):
        raise ValueError("components= is the file of `bi-components manifest --components file.mjs`: {\"contract\", \"library_version\", \"tags\", \"components\"}")
    contract = data.get("contract")
    if contract != CONTRACT or isinstance(contract, bool):
        found = "no contract" if contract is None else f"contract {contract!r}"
        raise ValueError(
            f"components=: the file has {found}, this version of bi_components reads contract {CONTRACT}. "
            "Write it again with the version of BI Components this package carries: bi-components manifest --components file.mjs > components.json"
        )
    tags, components = data.get("tags"), data.get("components")
    if not isinstance(tags, dict) or not isinstance(components, dict) or set(tags) != set(components):
        raise ValueError("components=: the file needs \"tags\" and \"components\", with the same tags: write it with bi-components manifest --components file.mjs")
    for tag, entry in components.items():
        if not isinstance(entry, dict) or not isinstance(entry.get("verdicts"), dict) or not isinstance(tags[tag], dict):
            raise ValueError(f"components=: <{tag}> needs its manifest in \"tags\" and {{{', '.join(COMPONENT_KEYS)}}} in \"components\"")
    return data


def with_components(manifest: dict, components: Any = None) -> dict:
    """The manifest of the library with the components of the file (`read_components`): their tags after those of the
    library, and what the outputs do with them. A tag of the library cannot be redefined."""
    if components is None:
        return manifest
    data = read_components(components)
    taken = [tag for tag in data["tags"] if tag in manifest["tags"]]
    if taken:
        raise ValueError(f"components=: <{taken[0]}> is a tag of the library: a component of a page has a prefix of its own (acme-...)")
    return {
        **manifest,
        "tags": {**manifest["tags"], **data["tags"]},
        "components": {**manifest.get("components", {}), **data["components"]},
    }
