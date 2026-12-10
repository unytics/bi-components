"""The model of the playground (POST /api/ask): a question in, a dashboard out, checked before the page shows it.

BIC_MODEL names a function `model(system=..., messages=...) -> text` that calls the model of your choice, as
`module:function`. Without it, the playground shows its recorded conversations only, and /api/ask answers 404.

    # my_models.py, on PYTHONPATH
    def ask(*, system, messages):          # messages: [{"role": "user" | "assistant", "content": text}]
        return my_client.complete(system=system, messages=messages)   # your provider, your SDK

`Agent.ask` runs the conversation loop of the package (`Conversation`): the model writes, the validator checks the
dashboard and its queries against what the engine declares, the problems go back to the model at most twice, and
the page shows only a dashboard that passed. The system prompt: system_prompt.md, its {{dictionary}} filled from the
engine. Delete this file (and /api/ask in server.py) if you do not want a model in your page.
"""

from __future__ import annotations

import importlib
import os
import re
from pathlib import Path
from typing import Any, Callable

from bi_components import Conversation

MAX_QUESTION = 2_000
MAX_HISTORY = 40          # messages
MAX_MESSAGE = 40_000      # characters: a dashboard written by a model, with its sentences
PROMPT = Path(__file__).with_name("system_prompt.md")

VIEWS_PROMPT = """## Views: for what the measures cannot answer

The measures above are certified. For a question they cannot answer (a top N within each group, a moving average,
a share within a group, a join with the countries), write a view: one SELECT in DuckDB SQL, then components with
table="its name", whose measure and by are SQL expressions on the columns of the view. The server checks and runs
the view; its components are marked exploratory. Never recompute a measure of the dictionary in a view.

<source-view name="NAME" date-column="date">select ... from orders join countries using (country) ...</source-view>
<bar-chart table="NAME" measure="sum(revenue)" by="region"></bar-chart>

- date-column: the date column of the view, for the period, time="month" and compare. Keep the dates in the view
  (no filter on the period): the page filters them.
- Only these tables, and standard SQL functions (no read_csv, no file):
{tables}
- One view per dataset, at most 8; a view reads tables, not another view.
"""


def model_from_env() -> tuple[Callable[..., str] | None, str | None]:
    """(the function named by BIC_MODEL, its name), or (None, None) when no model is connected."""
    name = os.environ.get("BIC_MODEL", "").strip()
    if not name:
        return None, None
    module, _, function = name.partition(":")
    return getattr(importlib.import_module(module), function), name


class Agent:
    """The prompts of the playground, and the loop that asks the model. `model`: the function that calls it (None:
    no model). `measures`: the file of measures; `engines`: the engines of the page (the views of "explore");
    `cube`: Cube, which the page asks itself (engines/cube.py), or None."""

    def __init__(self, model: Callable[..., str] | None = None, name: str | None = None, *, measures: Any, engines: Any, cube: Any = None, template: Path = PROMPT):
        self.model = model
        self.name = name if model else None   # shown in the page: the reply box then asks the model
        self.measures = measures
        self.engines = engines
        self.cube = cube
        self.template = template.read_text(encoding="utf-8")
        self._prompts: dict[str | None, str] = {}

    def system_prompt(self, engine_id: str | None = None) -> str:
        """The instructions a model receives: the grammar of the components and the data dictionary, written from
        the file of measures; with Cube, from the data model of Cube and the comparisons it declares; with
        exploration, the views it may write too."""
        engine_id = engine_id if engine_id in ("cube", "explore") else None
        if engine_id not in self._prompts:
            self._prompts[engine_id] = self._prompt(engine_id)
        return self._prompts[engine_id]

    def _prompt(self, engine_id: str | None) -> str:
        if engine_id == "explore" and "explore" in self.engines:
            tables = self.engines.running["explore"].registry.tables
            views = VIEWS_PROMPT.format(tables="\n".join(f"  {name}: {', '.join(columns)}" for name, columns in tables.items()))
            return self.template.replace("{{dictionary}}", self.measures.prompt_text()) + "\n" + views
        if engine_id != "cube" or self.cube is None:
            return self.template.replace("{{dictionary}}", self.measures.prompt_text())
        comparisons = self.cube.capabilities["comparisons"]
        dictionary = "\n\n".join([
            self.cube.prompt_text(),
            "Comparisons Cube answers (compare=\"NAME\", or a choice of option-filter option=\"period_comparison_method\"):\n"
            + "\n".join(f"- {item['name']}: {item['label']}" for item in comparisons)
            + "\nNo other comparison. year, month and previous are yoy, mom and prev_period.",
            "No params: no option-filter other than period_comparison_method and date_granularity.",
        ])
        # The switch of the template is a param of the file of measures; Cube's switch is its comparisons
        switch = re.search(r"^Business switch .*$", self.template, re.MULTILINE)[0]
        template = self.template.replace(switch, 'Comparison switch     <option-filter option="period_comparison_method" type="segmented" choices="yoy_364:Same weekdays, yoy:Same dates"></option-filter>')
        return template.replace("{{dictionary}}", dictionary)

    def conversation(self, engine_id: str | None = None, on_event: Callable[[dict], Any] | None = None) -> Conversation:
        """The loop of the package with the prompt of the playground: the answers are checked against the file of
        measures (with Cube, against what Cube declares: its names and its comparisons), and the problems go back to
        the model before anything is shown."""
        if engine_id == "cube" and self.cube is not None:
            return Conversation(self.model, capabilities=self.cube.capabilities, system=self.system_prompt("cube"), on_event=on_event)
        if engine_id == "explore" and "explore" in self.engines:
            # The views of the answer are checked as the server runs them, and come back as a token for its queries
            return Conversation(self.model, measures=self.measures, system=self.system_prompt("explore"), on_event=on_event, views=self.engines.running["explore"].registry)
        return Conversation(self.model, measures=self.measures, system=self.system_prompt(), on_event=on_event)

    def ask(self, question: Any, history: Any = (), engine_id: Any = None, on_event: Callable[[dict], Any] | None = None) -> dict:
        """One question to the model. What the page shows: the reply, the dashboard when it passed the validator,
        the problems when it did not, and the history to send with the next question.
        Raises LookupError when no model is connected, ValueError for what the page should not have sent."""
        if self.model is None:
            raise LookupError("No model is connected: set BIC_MODEL")
        if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
            raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
        engine_id = engine_id if engine_id in ("cube", "explore") else None
        answer = self.conversation(engine_id, on_event).ask(question.strip(), checked_history(list(history) if isinstance(history, (list, tuple)) else history))
        title = re.search(r"<h1[^>]*>([^<]{1,120})</h1>", answer["html"] or "")
        return {
            "ok": answer["ok"],
            "reply": answer["reply"],
            "html": answer["html"] if answer["ok"] else None,
            "title": title[1].strip() if title else question.strip()[:60],
            "problems": [problem["message"] for problem in answer["problems"]],
            "corrections": answer["corrections"],
            "history": answer["history"],
            "views": answer.get("views"),  # the token of its views, sent back with each batch of its queries
        }


def checked_history(history: Any) -> list[dict]:
    """The conversation as the page sent it: it runs in the browser of the visitor, so it is checked."""
    if not isinstance(history, list) or len(history) > MAX_HISTORY:
        raise ValueError(f"history is a list of at most {MAX_HISTORY} messages")
    for message in history:
        if not (isinstance(message, dict) and set(message) == {"role", "content"} and message["role"] in ("user", "assistant")
                and isinstance(message["content"], str) and len(message["content"]) <= MAX_MESSAGE):
            raise ValueError('each message of history is {"role": "user" | "assistant", "content": text}')
    return history
