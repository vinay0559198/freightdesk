# Run the full workflow locally

For a quick evaluation, start with the [offline demo](../README.md#try-it-with-one-email). Use a dedicated sandbox for the following steps. Avoid importing this project into a live instance that already has a FreightDesk installation. The example uses fixed local ports, container names and a webhook path.

## 1. Prepare the sandbox

The project targets Node.js 22.13 or later, npm, Docker Desktop and PostgreSQL 16. It was developed with n8n 2.49.6. Use an initialized n8n instance in Docker named `n8n-local` at `http://localhost:5678`. If starting from scratch, create a new container with persistent storage and complete the owner setup in your browser.

```sh
docker run -d --name n8n-local -p 127.0.0.1:5678:5678 -v freightdesk_n8n:/home/node/.n8n docker.n8n.io/n8nio/n8n:2.49.6
```

Keep ports 4321 and 55439 available for the web app and database. The containers use `host.docker.internal` to reach other local services. Run the following from the repository root.

```sh
npm ci
npm run setup
npm run build
docker compose --profile app up -d --build --wait
npm run import:n8n
```

The setup script creates a private `.env`, a database, a queue reader and a first administrator. The initial login is stored in `.local/login.txt`. Keep both files private. Retain the same environment file with its database.

The importer generates the workflow and creates a header credential plus a database reader credential in the target instance. A different container name can be supplied with `N8N_CONTAINER=your-container npm run import:n8n`. The importer stops if the workflow ID already exists.

## 2. Publish and try a simulated quotation

1. In n8n, open **AI Freight Quotation Lifecycle Automation** and publish it. Leave the Gmail nodes disabled.
2. Log in at [FreightDesk](http://127.0.0.1:4321). Use this exact origin. The app checks the origin on requests that change state.
3. Open **Inbox → Simulate email**. Enter the [sample inquiry](../examples/inquiry.txt) and a fictional sender such as `ops@harbor.example`.
4. Open the inquiry and choose **Prepare quotation**. Enter an illustrative cost of 1000 and a selling price of 1200 in USD. Choose **Save draft & generate PDF** and inspect **PDF preview**.
5. Submit the version for approval. In **Approval center**, approve the version. Verify that no quotation was delivered by the approval step alone.
6. Choose **Send quotation** to simulate a delivery. Inspect **Emails** and **Activity**. In sandbox mode, outbound receipts stay in PostgreSQL.
7. On a separate test request, edit an approved quote and check that the new version requires approval.

If a reply needs a decision, an authorized reviewer can open **Emails → Review decision**. Choose an outcome and save it. Use **Reply** separately to email the customer.

Use `npm run check:mail` for a transaction-based mail test. The optional `npm run seed` adds a large synthetic history. Skip it for an empty workspace. The separate smoke, verification and permission scripts expect a seeded sandbox and the original local test login.

## 3. Enable a local model if needed

Fresh installs use the deterministic field parser. To use Ollama, run a local Ollama service on port 11434 and check `ollama list` for the desired local model. This project was tested with Qwen 3.5 4B. Configure the private `.env` file.

```dotenv
AI_PROVIDER=ollama
OLLAMA_MODEL=qwen3.5:4b
```

```sh
npm run check:ollama
docker compose --profile app up -d --force-recreate --wait web
```

Check **Settings → Automation** for model availability and the workflow log for the provider used. The local adapter accepts up to 10,000 characters per inference. It reads email text. Check attachments and ambiguous details manually. If inference fails, the local rules take over and the result should be reviewed.

The optional `AI_PROVIDER=openai` adapter requires an API key and sends message text to an external service. Leave it disabled for local inference.

## 4. Connect a test Gmail mailbox only when ready

- Create your own Gmail OAuth credential in n8n with Gmail read-only and send permissions. Use the exact callback shown by n8n. Use a dedicated test mailbox. Never put OAuth secrets in this repository, in the workflow JSON or in a frontend setting.
- Assign the credential to **Quotation inbox**, **Gmail reply**, **Gmail text reply**, **Gmail send** and **Gmail text send**. Keep replies limited to the sender. The PDF nodes expect the binary field `data`. The text nodes have no attachment field.
- In the private environment, set `MAIL_FROM` to the connected address and `MAIL_OWNER` to the local administrator login. Set `MAIL_MODE=confirm` and keep `AUTO_ACK=false` until you have reviewed the thank-you template and authorized automatic replies. Restart the web container as in step 3.
- Enable the five Gmail nodes and republish the workflow. Send a fresh freight inquiry directly from a different account. The trigger checks matching inbox mail every minute. Use a clear subject such as “Freight quotation request”. Monitor n8n **Executions** and the FreightDesk **Inbox**.
- Set `AUTO_ACK=true` and recreate the web service to enable one automatic thank-you for eligible requests. All other live messages need owner confirmation. A quote also needs approval of the current version. Review the recipient and PDF before confirming. The confirmation expires after ten minutes.
- For uncertain delivery, check the Gmail Sent folder and the activity log. To pause live processing, disable the Gmail nodes, republish, revert to `MAIL_MODE=sandbox` and `AUTO_ACK=false` and recreate the web service.

## Notes for operators

The shipping terms, prices and company in the demo are fictional. Approve verified company rates before use. Staff in a workspace share access to customer records. Keep n8n execution data, logs, database backups, secrets and stored resume URLs private. The PDF renderer targets Western Latin text. Before exposing any service beyond the local machine, review authentication, authorization, network access, encryption, backups, retention and operational monitoring.
