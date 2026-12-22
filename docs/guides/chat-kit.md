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

The playground is a host of the kit, built with its public bricks only: [step 3](#3-make-the-shell-yours).

## Start in 5 minutes

### 1. Write the call to your model, and the app

One function, any provider: the system prompt, the messages and the tools in; a text and tool calls out. Then an engine, a model and a caller: the app is ready, with its page.

``` python
# app.py: uvicorn app:app
import duckdb
from bi_components import Caller, FileSystemArtifactStore, MeasuresEngine
from bi_components.chat import create_chat_app

def ask(*, system, messages, tools):
    reply = my_client.complete(system=system, messages=messages, tools=tools)   # your SDK
    return {"text": reply.text, "tool_calls": [{"id": c.id, "name": c.name, "arguments": c.input} for c in reply.calls]}

store = FileSystemArtifactStore("artifacts")
app = create_chat_app(MeasuresEngine("measures.yaml", duckdb.connect("orders.duckdb")), ask,
                      caller=lambda request: Caller(rights=None, artifacts=store))
```

The shapes of `messages` and `tools` are in the [reference](../reference/python/conversation.md#agent): adapt them to your provider in this function.

### 2. Or serve it from the command line

``` bash
pip install "bi-components[chat]"
python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv
```

Open <http://127.0.0.1:8000/>. Without `--measures`, the measures are guessed from the columns. To stream the answer, give `ask` a `stream` of the same call, which yields `{"thinking": delta}`, `{"text": delta}`, then `{"tool_calls": [...]}`: the page shows the thinking, the text as it is written and each call, with a Stop button.

### 3. Make the shell yours

The page of the kit has a thread, a panel and a simple sidebar. `model={"Fast": ask_fast, "Deep": ask_deep}` lets the person choose the model; `Caller(..., conversations=FileSystemConversationStore(f"data/{user.id}"))` saves each conversation, else the browser keeps them.

Your sidebar, pages and account menu are your page: `create_chat_app(..., page=my_html)` serves it at every address, yours included, beside the routes. It uses the bricks of `bi-components/chat`, with absolute addresses:

``` js
import { artifactCardHtml, createChat, createClient, defaultRequest } from 'bi-components/chat';

// Every request of the kit goes through one function: your headers, your token
const request = (url, init = {}) => defaultRequest(url, { ...init, headers: { ...init.headers, 'x-tenant': tenant } });
const client = createClient({ api: '/api', request });
const { title, ...settings } = await client.settings();   // models, bundle, history
const chat = createChat(element, { api: '/api', request, ...settings, sidebar: false, save: true,
  texts: { placeholder: 'Votre question…', empty: 'Aucun tableau' },   // every word, the panel's too
  onRoute: (url) => url?.pathname === '/library' && showLibrary(),
  onSidebar: (open) => { mySidebar.hidden = !open; },               // Ctrl+B and its button: chat.sidebarButtonHtml()
  onSave: () => renderMyList() });                                  // chat.openConversation(id), chat.newChat()
libraryButton.onclick = () => chat.navigate('library');
const { artifacts } = await client.artifacts.list();
myPage.innerHTML = `<ul class="bic-cards">${artifacts.map((item) => artifactCardHtml(item)).join('')}</ul>`;
```

Each conversation and artifact gets [its address](../reference/generative-ai.md#createchat-history). What your page chooses for a conversation (an account, a scope) goes in `chat.conversation.metadata`, saved and listed with it; your `caller(request)` checks it again. `client.modelInput()` gives what the model receives.

Your own `api/ask` (declared before you mount the app) keeps the [contract of the route](../reference/python/conversation.md#routes), `contract` included. Your `caller(request)` reads what the page sends with a question or its queries (`body`) in `request.state.body`. Every setting, method and event: [`createChat`](../reference/generative-ai.md#createchat).

A whole shell built this way: the [playground](https://github.com/unytics/bi-components/tree/main/docs/examples/server) (`server.py`, `static/playground_ui.js`).

## Bring your own chat

Open WebUI, the AI SDK or your React app keep their thread. They need three pieces of the library, not the kit.

``` python
from bi_components import Caller
from bi_components.agent import Agent
from bi_components.chat import create_chat_server

server = create_chat_server(engine, caller=lambda request: Caller(rights=rights_of_the_user(), artifacts=store),
                            artifact_url=lambda saved: f"/artifacts/{saved.id}")   # what your panel opens
turn = await Agent(ask, server).turn([*history, {"role": "user", "content": question}])
# turn.parts: what to show; turn.history: what to send back with the next question
```

`Agent(ask, server).stream(messages)` gives the same turn as events, as they happen ([streaming](../reference/python/conversation.md#agent)). Each part is a `text`, a `thinking`, a `tool`, a `visual` or an `artifact`: the [parts format](../reference/python/conversation.md#agent) is the contract any interface renders. Show a visual with `mountVisual(element, part)` (frozen figures: the frame asks nothing) and an artifact with `mountArtifactPanel(side, { artifact: part, resolveQuery: httpResolver('/api/queries') })`, from `bi-components`: its queries go to your server with the rights of who looks at it.

## Who is asking: the caller

The app reads each request through one function of yours, `caller(request)`, which returns a `Caller`: the `rights` handed to your engine as they are, the `user` (author of what they save), and their stores, `artifacts`, `skills` and `conversations`. Called once per request, it goes to every tool the model calls.

`create_chat_app(engine, ask, caller=lambda request: Caller(rights=rights_of(request.user), user=request.user.email, artifacts=store_of(request.user)))`: the model saves in the store of whoever asked.

No Claude artifact here: `save_artifact`, always there, opens a dashboard in the panel (nothing kept without a store); no `run_queries`. `get_skill`, `save_skill` and the tools of your application go in `tools`, `tools=[..., HostTool(name, description, input_schema, run)]`: `run(arguments, *, caller)` gets the arguments of the model, checked against the schema, and the caller; what it raises as a `ValueError` (or an error of the package) is told to the model. Details: [Caller and HostTool](../reference/python/conversation.md#caller).

## Skills: analyses the model learns

A skill is a markdown document that teaches the model one kind of analysis: a `SKILL.md` whose front matter gives its `name` (a slug) and its `description` (when to use it), then its steps, as the Agent Skills convention writes it. Reviewed skills live in a folder of your repository, `skills/<id>/SKILL.md`, read-only and reviewed like code; each user may keep their own, in a store your server gives them. Each skill has an opaque `id`, apart from its name: two skills of one name may coexist.

Give them in the caller, in layers, and name the tools: `Caller(..., skills=LayeredSkillStore(FileSystemSkillStore("skills", read_only=True, metadata={"label": "Certified"}), store_of(user)))`, with `tools=TOOLS`. At each question, the prompt lists the skills of the person, `- name (id: X, Certified): description`; the model reads one with `get_skill(id)` when a question calls for it, and keeps a new one with `save_skill` when the person asks. A reviewed skill is not overwritten: the model saves a copy of its own. Without the skill tools, nothing changes. Examples and a storage of yours: [Skills](../reference/python/skills.md#skills).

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
