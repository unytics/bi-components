# Google Chat: post an output in a space

`<output-chat>` writes `chat.json`: `{ text, cardsV2 }`, the body a webhook of a Google Chat space takes. Google Chat draws no chart, and a card from a webhook shows no image of yours: the key figures are `decoratedText`, a bar chart becomes text bars (`▇▇▇▇▇▇ €19,114`, ten at most), a line a short text of its trend, a table a grid of 10 rows and 3 columns, a tab group collapsible sections.

## 1. Add a webhook to the space

In Google Chat (a Google Workspace account; an admin may have turned webhooks off):

1. Open the space, its name, **Apps & integrations**, **Webhooks**, **Add webhooks**.
2. Name it ("Sales reports"), **Save**, and copy its URL into the secrets of your server. The URL holds its key: whoever has it posts in the space.

## 2. Post the card

```python
import json, os, urllib.request
from bi_components.outputs import render_with_engine

result = render_with_engine(html, engine, "chat", rights=rights_of_the_space)
request = urllib.request.Request(os.environ["CHAT_WEBHOOK_URL"], data=json.dumps(result.chat.payload).encode(),
                                 headers={"Content-Type": "application/json; charset=UTF-8"})
urllib.request.urlopen(request)
```

From Node, post `chat.json` the same way. Add `&messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD` and a `thread.threadKey` to the body to post each week in the same thread.

## What Google Chat gets

- `text`: the notification, with the title and the key figures.
- A card: the title and the selection in its header, the key figures two per row, a section per part of the output.
- 32,000 bytes and 100 widgets at most: the render refuses a larger card.
- Texts of the data are escaped for the HTML subset of Google Chat; a link is a button when it is an `https` address.

Check a card in the [Card Builder](https://addons.gsuite.google.com/uikit/builder): the Chat tab of a page draws an approximate preview of the message; its **Code** view copies the `card` of `cardsV2`, what the Builder takes (or, under **Message**, `chat.json`). Paste the card there for the exact rendering. The [reference](../reference/outputs.md#limits) lists every limit.

## Send it from your server

BI Components renders and never sends: your server renders with [`render_with_engine`](../reference/python.md) and posts the `payload` of the card, on a schedule or on demand. In the [playground](https://unytics.io/bi-components/examples/playground/?c=outputs-chat), **Schedule** in the header of the panel does it on its server; **Send now** runs the same render and send at once, to a destination of the server or the webhook of a space you paste (step 1), used for that send only.
