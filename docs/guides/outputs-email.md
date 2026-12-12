# Email: send an output with its attachments

`<output-email>` writes the email: an HTML of tables and inline styles, as Outlook, Gmail and Apple Mail draw it, 600 pixels wide; its charts as PNG images inside the message (`cid:`), drawn by ECharts at twice the pixels; a text version; the files it attaches (`attach="#data, #chart"`: the ids of an `<output-xlsx>` and of an `<output-png>`). The render writes `email.eml`, the whole message without sender or recipients, and `email.html`.

```html
<output-xlsx id="data" include="#detail" file-name="monthly-sales"></output-xlsx>
<output-png id="chart" include="#countries"></output-png>
<output-email subject="Monthly sales · {period}" preheader="Revenue, orders and the countries"
              include="#kpis, #countries" attach="#data, #chart"></output-email>
```

`subject` takes `{period}`, `{as_of}` and `{title}`, never a figure: the validator refuses digits next to a measure there. `preheader` is the line a mailbox shows after the subject.

## Send it

The Python package gives the message three ways; none sends it.

```python
from bi_components.outputs import render_with_engine

email = render_with_engine(html, engine, "email", rights=rights_of_the_list).email

# SMTP: an email.message.EmailMessage
message = email.to_mime(sender="reports@example.com", to=["sales@example.com"])
with smtplib.SMTP_SSL("smtp.example.com") as smtp:
    smtp.login(user, password)
    smtp.send_message(message)

# Microsoft Graph: the JSON body of POST /users/{id}/sendMail
body = email.to_graph_message(to=["sales@example.com"])

# A file: the .eml opens in Outlook, Apple Mail, Thunderbird
Path("monthly-sales.eml").write_bytes(email.to_eml(sender="reports@example.com", to=["sales@example.com"]))
```

- **Microsoft Graph** takes 3 MB per attachment in JSON: `to_graph_message` refuses more. Send the `.eml` instead, base64-encoded, with `Content-Type: text/plain`, to the same endpoint.
- **Gmail API**: `users.messages.send` with `raw`, the `.eml` in base64url.
- **Node**: `email.eml` of `bi-components render` goes to any SMTP library that takes a raw message (nodemailer: `raw`), with the headers `From` and `To` added.

## What the email holds

- The title, the selection ("November 2026 · Channel: Web"), "Data at" and its time zone.
- The key figures in a table of up to three per row, their change coloured by `good`; charts as images with their alternative text; tables of 25 rows by default (`max-rows`); a tab group as sections one below the other.
- A button "Open the dashboard" when `link` is an `https` address.
- An HTML under 100 KB (Gmail clips longer mails: a warning at 90 KB), 10 MB of images and attachments at most.
- Every text of the data escaped; the Excel file holds values, never a formula.

The Email tab of a page shows the message as sent and downloads the `.eml`. The [reference](../reference/outputs.md#limits) lists every limit.
