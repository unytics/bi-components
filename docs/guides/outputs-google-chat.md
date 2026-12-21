# Google Chat: post an output in a space

`<output-google-chat>` writes `google_chat.json`: `{ text, cardsV2 }`, the body a webhook of a Google Chat space takes. Google Chat draws no chart, and a card from a webhook shows no image of yours: the key figures are `decoratedText`, a bar chart becomes text bars (`▇▇▇▇▇▇ €19,114`, ten at most), a line a short text of its trend, a table a grid of 10 rows and 3 columns, a tab group collapsible sections.

## Two ways to deliver it

The card is the same; only the way it travels changes. `bi_components.channels` has both ([reference](../reference/python/outputs.md#channels)).

| | Webhook | Chat app |
|---|---|---|
| Where | The one space of the webhook | Any space the app was added to, and threads |
| Setup | A few clicks in the space | A Google Cloud project, a service account |
| Best for | One report to one space | Many spaces, a company-wide setup |

Both need a Google Workspace account; an admin may have turned webhooks or apps off.

## The quick way: a webhook

1. Open the space, its name, **Apps & integrations**, **Webhooks**, **Add webhooks**.
2. Name it ("Sales reports"), **Save**, and copy its URL into the secrets of your server. The URL holds its key: whoever has it posts in the space.

```python
import os
from bi_components import Artifact
from bi_components.channels import GoogleChatWebhook

result = Artifact(html=html).render(engine, outputs="google_chat", rights=rights_of_the_space)
print(GoogleChatWebhook(os.environ["CHAT_WEBHOOK_URL"]).send(result.google_chat))   # SendResult(ok=True, message='Sent to Google Chat')
```

## A Chat app

**1. A project.** In the [Google Cloud console](https://console.cloud.google.com/), choose or create a project, then **APIs & Services**, **Enable APIs**, **Google Chat API**.

**2. A service account.** **IAM & Admin**, **Service accounts**, **Create service account** (no role needed). On it, **Keys**, **Add key**, **JSON**: store that file in the secrets of your server (a secret manager), never in a repository.

**3. The app.** **Google Chat API**, **Configuration**: a name ("Sales reports"), an avatar URL, a description; under **Functionality**, **Join spaces and group conversations**; under **Visibility**, the people or groups who may add it. **Save**.

**4. Add it to the space.** In the space, **Apps & integrations**, **Add apps**, search its name. The id of the space is in its address: `chat.google.com/room/AAAA…` is `spaces/AAAA…`.

**5. Send.** `pip install "bi-components[google]"` (it signs the token with the key).

```python
import json, os
from bi_components.channels import GoogleChatBot

app = GoogleChatBot(json.loads(os.environ["CHAT_SERVICE_ACCOUNT"]), "spaces/AAAA…", thread_key="weekly-sales", name="sales")
print(app.send(result.google_chat))   # a token for the scope chat.bot, then spaces.messages.create
```

`thread_key` posts each week in the same thread. With google-auth or workload identity, give `token=` a function that returns an access token instead of the key.

## Test it, and what goes wrong

Send once by hand from your server, then schedule it. The message of `SendResult` is Google's own words, without the key or the URL:

- « This Chat app is not a member of this space »: add it (step 4).
- `PERMISSION_DENIED` or « Google Chat API has not been used in project »: enable the API in the project of the service account (step 1).
- `invalid_grant`: the key was deleted or the clock of the server is wrong.
- « API key not valid » from a webhook: it was deleted; make another.

## What Google Chat gets

- `text`: the notification, with the title and the key figures.
- A card: the title and the selection in its header, the key figures two per row, a section per part of the output.
- 32,000 bytes and 100 widgets at most: the render refuses a larger card.
- Texts of the data are escaped for the HTML subset of Google Chat; a link is a button when it is an `https` address.

Check a card in the [Card Builder](https://addons.gsuite.google.com/uikit/builder): the Google Chat tab of a page draws an approximate preview of the message; its **Code** view copies the `card` of `cardsV2`, what the Builder takes (or, under **Message**, `google_chat.json`). Paste the card there for the exact rendering. The [reference](../reference/outputs.md#limits) lists every limit.

## Send it from your server

Rendering never touches the network; `bi_components.channels` is an optional sending brick, stateless, with no scheduling. Your server renders with [`Artifact.render`](../reference/python/outputs.md#outputs) and posts the `payload` of the card, on a schedule of its own or on demand. In the [playground](https://unytics.io/bi-components/examples/playground/chat/outputs-google-chat), **Schedule** in the header of the panel does it on its server; **Send now** runs the same render and send at once, to a destination of the server or the webhook of a space you paste (step 1), used for that send only.
