---
budget: guide
---

# A conversational app

<span class="setup__tag setup__tag--accent">Who writes the tags? 2 · A model in your app</span>

Your model answers with figures and dashboards, in a chat of your own. The library holds the hard parts: the loop that calls the tools of the [MCP server](../reference/mcp-server.md), and the sealed frames that show what the model wrote. The chat around them is a starter kit, or yours.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/chat-kit.svg"
</figure>

**Choose it when** your users ask questions in your app, with your model. In Claude or ChatGPT, the client is the chat: see [Claude and ChatGPT](claude-chatgpt.md). For a dashboard you show yourself, without a conversation: [A model in your app](model-in-your-app.md).

--8<-- "docs/examples/_cards/playground.md"

The playground is the kit, with a sidebar, viewer profiles and recorded conversations around it.

## Start in 5 minutes

### 1. Write the call to your model

One function, any provider: the system prompt, the messages and the tools in; a text and tool calls out.

``` python
# my_models.py
def ask(*, system, messages, tools):
    reply = my_client.complete(system=system, messages=messages, tools=tools)   # your SDK
    return {"text": reply.text, "tool_calls": [{"id": c.id, "name": c.name, "arguments": c.input} for c in reply.calls]}
```

The shapes of `messages` and `tools` are in the [reference](../reference/python/conversation.md#agent). Adapt them to your provider in this function: the package has no SDK of its own.

### 2. Serve the kit

``` bash
pip install "bi-components[chat]"
python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv
```

To stream the answer, give `ask` a `stream` of the same call, which yields `{"thinking": delta}`, `{"text": delta}`, then `{"tool_calls": [...]}`: the page shows the thinking in a block that folds once the answer starts, the text as it is written, each call as it starts and ends, with a Stop button. Without it, the answer comes whole. The answers render Markdown tables.

Open <http://127.0.0.1:8000/>. Without `--measures`, the measures are guessed from the columns. `--engine module:attribute` takes an engine of yours.

### 3. Copy it, then adapt

The app is [`bi_components/chat.py`](https://github.com/unytics/bi-components/blob/main/python/src/bi_components/chat.py), a page and a few endpoints. Copy it to add a sign-in, the rights of each viewer, a store for the dashboards and your instructions (`instructions=`): all but the instructions go in one function, `caller(request)` ([below](#who-is-asking-the-caller)). `model={"Fast": ask_fast, "Deep": ask_deep}` lets the person choose the model. The page is `createChat` of `bi-components/chat`, with `chat.css`: replace its texts, its colours (`--bic-chat-*`) or its parts. Its sidebar has **New chat**, the person's conversations, artifacts and skills. `Caller(..., conversations=FileSystemConversationStore(f"data/{user.id}"))` saves each conversation after each answer; without it, the browser keeps them ([routes](../reference/python/conversation.md#chat)).

## Bring your own chat

Open WebUI, the AI SDK or your React app keep their thread. They need three pieces of the library, not the kit.

``` python
from bi_components import Caller
from bi_components.agent import Agent
from bi_components.mcp import DEFAULT_TOOLS, create_mcp_server

server = create_mcp_server(engine, caller=lambda request: Caller(rights=rights_of_the_user(), artifacts=store),
                           tools=[*DEFAULT_TOOLS, "save_artifact"], artifact_url=lambda saved: f"/artifacts/{saved.id}")
turn = await Agent(ask, server).turn([*history, {"role": "user", "content": question}])
# turn.parts: what to show; turn.history: what to send back with the next question
```

`Agent(ask, server).stream(messages)` gives the same turn as events, as they happen: the thinking and the text as the model writes them, each call as it starts and ends, then the turn ([streaming](../reference/python/conversation.md#agent)). Each part is a `text`, a `thinking`, a `tool` (a call, shortened), a `visual` or an `artifact`: the [parts format](../reference/python/conversation.md#agent) is the contract any interface renders. Show a visual and an artifact in sealed frames:

``` js
import { mountVisual, mountArtifactPanel, httpResolver } from 'bi-components';   // dist/bi-components-host.js

mountVisual(element, part);   // frozen figures: the frame asks nothing
const panel = mountArtifactPanel(side, { artifact: part, resolveQuery: httpResolver('/api/queries') });
```

A visual holds its figures, read by `query_data` with the rights of who asked. An artifact holds none: its queries go to your server with the rights of who looks at it.

## Who is asking: the caller

The app reads each request through one function of yours, `caller(request)`, which returns a `Caller`: the `rights` handed to your engine as they are, the `user` (author of what they save), and their stores, `artifacts`, `skills` and `conversations`. Called once per request, it goes to every tool the model calls.

`create_chat_app(engine, ask, caller=lambda request: Caller(rights=rights_of(request.user), user=request.user.email, artifacts=store_of(request.user)), tools=[*DEFAULT_TOOLS, "save_artifact"])`: the model saves in the store of whoever asked.

`save_artifact`, `get_skill` and `save_skill` come only when `tools` names them; without a store in the caller, the tool tells the model nothing is kept. The tools of your application go in the same list, `tools=[..., HostTool(name, description, input_schema, run)]`: `run(arguments, *, caller)` gets the arguments of the model, checked against the schema, and the caller; what it raises as a `ValueError` (or an error of the package) is told to the model. Details: [Caller and HostTool](../reference/python/conversation.md#caller).

## Skills: analyses the model learns

A skill is a markdown document that teaches the model one kind of analysis: a `SKILL.md` whose front matter gives its `name` (a slug) and its `description` (when to use it), then its steps, as the Agent Skills convention writes it. Reviewed skills live in a folder of your repository, `skills/<id>/SKILL.md`, read-only and reviewed like code; each user may keep their own, in a store your server gives them. Each skill has an opaque `id`, apart from its name: two skills of one name may coexist.

Give them in the caller, in layers, and name the tools: `Caller(..., skills=LayeredSkillStore(FileSystemSkillStore("skills", read_only=True, metadata={"label": "Certified"}), store_of(user)))`, with `tools=[*DEFAULT_TOOLS, *SKILL_TOOLS]`. At each question, the prompt lists the skills of the person, `- name (id: X, Certified): description`; the model reads one with `get_skill(id)` when a question calls for it, and keeps a new one with `save_skill` when the person asks. A reviewed skill is not overwritten: the model saves a copy of its own. Without the skill tools, nothing changes. Examples and a storage of yours: [Skills](../reference/python/skills.md#skills).

## Who checks what

| Check | The frame | The tools | Your server |
|---|---|---|---|
| The dashboard cannot reach your page | yes | | |
| The tags, names and figures of a visual | | yes | |
| The queries of a live dashboard | | | yes, with the viewer's rights |

## Go further

| To | See |
|---|---|
| The loop and the parts | [`bi_components.agent`](../reference/python/conversation.md#agent) |
| The options of `mountVisual` and `mountArtifactPanel` | [Conversation parts](../reference/embed-dashboard.md#conversation-parts) |
| The tools the model calls | [MCP server](../reference/mcp-server.md) |
| Skills: stores, tools, a storage of yours | [Skills](../reference/python/skills.md#skills) |
| A complete app on the kit | [Playground](../examples/code/server.md) |
