# Email: send an output with its attachments

`<output-email>` writes the email: an HTML of tables and inline styles, as Outlook, Gmail and Apple Mail draw it, 600 pixels wide; its charts as PNG images inside the message (`cid:`), drawn by ECharts at twice the pixels; a text version; the files it attaches (`attach="#data, #chart"`: the ids of an `<output-xlsx>` and of an `<output-png>`). The render writes `email.eml`, the whole message without sender or recipients, and `email.html`.

```html
<output-xlsx id="data" include="#detail" file-name="monthly-sales"></output-xlsx>
<output-png id="chart" include="#countries"></output-png>
<output-email subject="Monthly sales · {period}" preheader="Revenue, orders and the countries"
              include="#kpis, #countries" attach="#data, #chart"></output-email>
```

`subject` takes `{period}`, `{as_of}` and `{title}`, never a figure: the validator refuses digits next to a measure there. `preheader` is the line a mailbox shows after the subject.

## Send it with SendGrid

`bi_components.channels` sends the email as rendered: HTML and text, the charts inline, the files attached ([reference](../reference/python.md#channels)).

1. **An account.** At [sendgrid.com](https://sendgrid.com), sign up (the free plan sends 100 emails a day).
2. **A sender.** **Settings**, **Sender Authentication**: **Authenticate Your Domain** (records to add at your DNS, the best for delivery), or **Verify a Single Sender** (one address, a confirmation email). SendGrid refuses any other `From`.
3. **A key.** **Settings**, **API Keys**, **Create API Key**, **Restricted Access**, only **Mail Send**. Copy it (`SG.…`, shown once) into the secrets of your server.
4. **Send.**

```python
import os
from bi_components.channels import SendGridEmail
from bi_components.outputs import render_with_engine

result = render_with_engine(html, engine, "email", rights=rights_of_the_list)
mail = SendGridEmail(os.environ["SENDGRID_API_KEY"], "reports@example.com", to=["sales@example.com"])
print(mail.send(result.email))   # SendResult(ok=True, message='Sent by email to 1 recipient')
```

An email channel also takes an Excel or PNG output, sent attached: render it too (`["email", "data"]`), then `mail.send(result.outputs["data"])`.

## Or with SMTP, Microsoft Graph, a file

```python
from bi_components.channels import SmtpEmail

SmtpEmail("smtp.example.com", "reports@example.com", ["sales@example.com"], username=user, password=password).send(result.email)
body = result.email.to_graph_message(to=["sales@example.com"])            # POST /users/{id}/sendMail
Path("monthly-sales.eml").write_bytes(result.email.to_eml(sender="reports@example.com", to=["sales@example.com"]))
```

- `SmtpEmail` sends the MIME message as it is: STARTTLS on port 587, or `tls="ssl"` on 465. Another provider: a subclass of `EmailChannel` with its `deliver`.
- **Microsoft Graph** takes 3 MB per attachment in JSON: `to_graph_message` refuses more. Send the `.eml` instead, base64-encoded, with `Content-Type: text/plain`, to the same endpoint.
- **Gmail API**: `users.messages.send` with `raw`, the `.eml` in base64url.
- **Node**: `email.eml` of `bi-components render` goes to any SMTP library that takes a raw message (nodemailer: `raw`), with the headers `From` and `To` added.

## Test it, and what goes wrong

Send to yourself first. The message of `SendResult` is the provider's own words, without the key or the addresses:

- « The from address does not match a verified Sender Identity »: verify the sender (step 2), or use the address you verified.
- HTTP 401 or 403 from SendGrid: the key was copied wrong, revoked, or lacks **Mail Send**.
- The email lands in spam: authenticate your domain rather than a single sender.

## What the email holds

- The title, the selection ("November 2026 · Channel: Web"), "Data at" and its time zone.
- The key figures in a table of up to three per row, their change coloured by `good`; charts as images with their alternative text; tables of 25 rows by default (`max-rows`); a tab group as sections one below the other.
- A button "Open the dashboard" when `link` is an `https` address.
- An HTML under 100 KB (Gmail clips longer mails: a warning at 90 KB), 10 MB of images and attachments at most.
- Every text of the data escaped; the Excel file holds values, never a formula.

The Email tab of a page shows the message as sent and downloads the `.eml`. The [reference](../reference/outputs.md#limits) lists every limit.
