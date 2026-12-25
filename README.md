![FreightDesk. Freight quotes with local AI. One n8n workflow, two human decisions.](docs/banner.png)

# FreightDesk

Freight quotation workflow with local AI extraction, company pricing, versioned PDFs and human approval before Gmail delivery. Built with React, JavaScript, Next.js, n8n and PostgreSQL.

A customer asks for an ocean freight quote. An employee approves the PDF. Before anyone sends it, the carrier changes the rate. **Should the original approval still count?**

In FreightDesk, an edit creates a fresh quotation version. The team must review that version before the mailbox owner can confirm delivery. A single n8n workflow coordinates email intake, pricing, both decisions and follow-ups.

[Watch the 39-second walkthrough](docs/walkthrough.mp4) · [Read the sample request](examples/inquiry.txt) · [Open the example quotation](examples/quotation.pdf) · [Inspect the n8n workflow](workflow/AI%20Freight%20Quotation%20Lifecycle%20Automation.json)

![Illustrative views of shipment extraction, version approval and a Gmail confirmation with fictional customer information](docs/stages.png)

## Try it with one email

Use Node.js 22.13 or later and npm. Run these commands from the repository root.

```sh
npm ci
npm run demo
```

The [demo script](scripts/demo.js) reads a fictional Chennai-to-Singapore inquiry, runs the field parser and uses the application's PDF renderer. Open [the result](examples/quotation.pdf) to see what the customer receives. The demo runs offline after dependency installation. It needs no credentials, database or AI service and sends no email.

| Example input | Result |
| --- | --- |
| One 40HC container, cotton garments, 8,500 kg | Quantity is **1**. Weight stays in its own field. |
| Internal cost of USD 1,000 and a selling price of USD 1,200 | The PDF shows **USD 1,200**. The employee workspace retains the cost and gross profit. |
| A change after approval | In the full app, a new version requires fresh approval and a new send confirmation. |

The walkthrough uses illustrative screens and fictional amounts. The embedded quotation comes from the application. The offline demo covers parsing and PDF creation. Follow the [local setup guide](docs/setup.md) for the full approval lifecycle.

## React and JavaScript

The interface uses React and JSX with Next.js. [The page](app/page.jsx) coordinates the workspace. [Dashboard](app/components/Dashboard.jsx), [lists](app/components/WorkspaceList.jsx), [pricing](app/components/QuotationEditor.jsx) and [settings](app/components/Settings.jsx) are separate React components. The [API handler](app/api/%5B...route%5D/route.js), server modules and scripts use plain JavaScript.

## How it works

```mermaid
flowchart TD
    A[New Gmail message] --> B[Classify and check thread]
    B -->|Customer reply| C[Update status or ask for review]
    B -->|New request| D[Acknowledge if enabled]
    D --> E[Extract shipment fields]
    E -->|Missing data| F[Employee completes details]
    E -->|Complete| G{Valid approved rate?}
    G -->|Yes| H[Calculate price]
    G -->|No| I[Employee enters price]
    F --> I
    H --> J[Create version and PDF]
    I --> J
    J --> K{Employee review}
    K -->|Revise| I
    K -->|Reject| L[Stop]
    K -->|Approve| M[Mailbox owner reviews recipient and PDF]
    M -->|Confirm| N[Gmail sends quotation]
    M -->|Edit| I
    N --> O[Record receipt and schedule follow-up]
```

**Local inference.** With Ollama enabled, Qwen classifies messages, extracts shipment fields and drafts follow-ups. The server validates the fields against the message. In this mode, failures fall back to local rules. Gmail handles mail transport. Attachment contents are outside the extraction scope.

**Pricing.** The server checks company rates by route, mode, equipment, approval and dates. When a rate is missing, staff enter a price. The model has no authority to set rates.

**Human decisions.** Two n8n Wait nodes separate approval from delivery. A live send requires the designated mailbox owner's one-time confirmation. The server checks the recipient, version, document and expiration. An optional thank-you for an eligible new request is the only automatic customer email.

**Audit trail.** PostgreSQL stores incoming messages, quote versions, documents, approval decisions, jobs and delivery results. Uncertain sends require reconciliation before retrying.

## Where to look

| Area | Implementation |
| --- | --- |
| React, JSX and Next.js workspace | [Workspace](app/page.jsx), [inbox and lists](app/components/WorkspaceList.jsx), [quotation detail](app/components/QuotationDetail.jsx), [forms](app/components/ActionForm.jsx) |
| Workflow and data model | [n8n generator](scripts/workflow.js), [engine](lib/engine.js), [PostgreSQL schema](db/schema.sql) |
| Local AI and validation | [Model adapter](lib/model.js), [extraction](lib/ai.js) |
| Pricing and customer documents | [Rate matching and versioning](lib/core.js), [PDF renderer](lib/document.js) |
| Approvals and delivery | [Employee actions](lib/actions.js), [send confirmation](lib/outbound.js) |

## Verification

| Command | What it checks |
| --- | --- |
| `npm run check` | JavaScript syntax, JSX parsing and offline behavior tests |
| `npm run build` | Production build of the web application |
| `npm run demo` | Offline inquiry parsing, field validation and PDF output |
| `npm run check:mail` | With a local test database, exercises duplicate protection, approval, owner confirmation and replay handling in a rolled-back transaction with network requests blocked |
| `npm run check:ollama` | With a local model, exercises extraction, ambiguous replies, drafts and offline fallback |

## Project scope

FreightDesk is a single-company local prototype. The export starts in sandbox mode with all five Gmail nodes disabled. The repository includes no live accounts, customer messages or production data. The same administrator can perform both approval and delivery. Teams that require two different people would need to enforce that separately.

See [setup and operating limits](docs/setup.md) before enabling Gmail. Treat all example rates and documents as fictional.
