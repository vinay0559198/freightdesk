"use client";
import { useState } from "react";
import { FileText, ArrowRight, Send } from "lucide-react";
import { date, money } from "../shared/format.js";
import { roles, modes, shipments } from "../shared/fields.js";
import { api } from "../shared/api.js";
import { val, Field } from "./Common.jsx";
export function ActionForm({ kind, data, i, run, close, busy, record }) {
  const task = data.tasks.find((f) => f.inquiry_id === i?.id);
  const demo =
    "Please send a freight quotation.\n\nOrigin: Shanghai\nDestination: Rotterdam\nMode: Ocean\nEquipment: 40HC\nCargo: Office furniture\nQuantity: 1\nWeight: 9,400 kg\nIncoterm: FOB";
  const labels = {
    create: "Save inquiry",
    rate: "Save rate",
    csv: "Import rates",
    employee: "Save employee",
    assign: "Assign employee",
    intake: "Process with n8n",
    simulate: "Receive reply",
    approve: "Approve version " + i?.version,
    reject: "Reject quotation",
    revision: "Request revision",
    submit: "Submit for approval",
    send: "Send quotation",
    reply: "Send reply",
    follow: "Send follow-up",
    password: "Change password",
    resolve: "Save decision",
    approveRate: "Approve rate",
  };
  const outgoing = ["send", "reply", "follow", "acknowledge"].includes(kind);
  const real = outgoing && !i.sandbox;
  const [review, reviewed] = useState(null);
  const [error, report] = useState("");
  const [working, setWorking] = useState(false);
  const [draft, writeDraft] = useState();
  if (review)
    return (
      <>
        <div className="formbody">
          <div className="notice warn">
            This will send a real Gmail message. Check the recipient and content
            below.
          </div>
          <div className="reviewmail">
            <p>
              <b>From</b> {review.from}
            </p>
            <p>
              <b>To</b> {review.to}
            </p>
            <p>
              <b>Subject</b> {review.subject}
            </p>
            <div>{review.body}</div>
            {review.attachment && (
              <a
                className="link"
                target="_blank"
                href={"/api/pdf/" + review.attachment}
              >
                <FileText size={15} />
                {review.filename}
              </a>
            )}
          </div>
          <small>
            Confirmation expires after 10 minutes and applies to this email
            only.
          </small>
        </div>
        <div className="footer">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => reviewed(null)}
          >
            Back
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(kind, { preview: review.preview, confirm: true }, true)
            }
          >
            <Send size={15} />
            {busy ? "Sending…" : "Confirm & send via Gmail"}
          </button>
        </div>
      </>
    );
  return (
    <form
      onSubmit={async (e) => {
        const b = val(e);
        if (real) {
          setWorking(true);
          report("");
          writeDraft(b.body);
          try {
            reviewed(
              await api("action", {
                action: "previewMail",
                kind,
                body: b.body,
                id: i.id,
                qid: i.qid,
                version: i.version,
              }),
            );
          } catch (e) {
            report(e.message);
          } finally {
            setWorking(false);
          }
          return;
        }
        if (kind === "csv") b.csv = await b.file.text();
        if (kind === "employee") {
          b.userId = record?.id;
          b.active = b.active !== "Disabled";
        }
        if (kind === "approveRate") b.rate = record.id;
        run(kind, b, true);
      }}
    >
      <div className="formbody fields">
        {kind === "intake" && (
          <>
            <div className="notice full">
              Sandbox inbox · This sample runs through your local n8n workflow.
              No email leaves the app.
            </div>
            <Field label="Customer" name="name" value="Emma Carter" />
            <Field label="Company" name="company" value="Harbor Supply" />
            <Field
              label="From"
              name="email"
              type="email"
              full
              value="emma@harbor.example"
            />
            <Field
              label="Subject"
              name="subject"
              full
              value="Freight quotation request"
            />
            <Field
              label="Message"
              name="body"
              type="textarea"
              rows={11}
              full
              value={demo}
            />
          </>
        )}
        {kind === "create" && (
          <>
            <Field name="company" label="Customer company" />
            <Field name="name" label="Contact name" />
            <Field name="email" type="email" label="Email" full />
            {shipments.slice(0, 6).map(([l, k]) => (
              <Field
                key={k}
                name={k}
                label={l}
                optional
                options={k === "mode" ? modes : null}
                type={k === "quantity" ? "number" : "text"}
              />
            ))}
          </>
        )}
        {kind === "rate" && (
          <>
            {shipments.slice(0, 4).map(([label, k]) => (
              <Field
                key={k}
                name={k}
                label={label}
                optional={k === "equipment"}
                options={k === "mode" ? modes : null}
              />
            ))}
            <Field name="source" label="Carrier or agent" />
            <Field
              name="currency"
              label="Currency"
              value={data.config.currency}
              pattern="[A-Z]{3}"
            />
            <Field
              name="base"
              type="number"
              min=".01"
              step=".01"
              label="Freight per unit"
            />
            <Field
              name="extra"
              label="Surcharges per unit"
              value={0}
              type="number"
              min="0"
              step=".01"
            />
            <Field
              type="date"
              label="Effective from"
              name="starts"
              value={date()}
            />
            <Field
              name="expires"
              label="Expires on"
              type="date"
              value={date(30)}
            />
            <Field label="Verified transit time" optional name="transit" full />
          </>
        )}
        {kind === "csv" && (
          <>
            <a href="/rates.csv" download className="link full">
              Download CSV template
            </a>
            <Field
              name="file"
              label="CSV rate sheet"
              type="file"
              accept=".csv"
              full
            />
          </>
        )}
        {kind === "approveRate" && (
          <div className="full">
            Approve {record.source} for {record.origin} → {record.destination}{" "}
            at {money(record.base + record.extra, record.currency, true)} per
            unit?
          </div>
        )}
        {kind === "employee" && (
          <>
            {!record && (
              <>
                <Field label="Full name" name="name" />
                <Field label="Work email" type="email" name="email" />
              </>
            )}
            <Field
              name="role"
              label="Role"
              options={roles}
              value={record?.role || roles[1]}
            />
            <Field
              name="active"
              label="Access"
              options={["Enabled", "Disabled"]}
              disabled={!record}
              value={record?.active === false ? "Disabled" : "Enabled"}
            />
            <Field
              name="password"
              label={
                record
                  ? "New password · leave empty to keep current"
                  : "Initial password · 12 characters minimum"
              }
              full
              type="password"
              autoComplete="new-password"
              minLength={12}
              optional={!!record}
            />
          </>
        )}
        {kind === "password" && (
          <Field
            name="password"
            label="New password · 12 characters minimum"
            type="password"
            minLength={12}
            full
          />
        )}
        {kind === "assign" && (
          <Field
            name="owner"
            options={data.users.filter((u) => u.active)}
            value={i.owner_id}
            label="Assigned to"
            full
          />
        )}
        {kind === "resolve" && (
          <>
            <Field
              selectPrompt="Choose an outcome"
              name="choice"
              label="Customer response"
              options={
                i.sent_at
                  ? [
                      { id: "ACCEPTED", name: "Accepted" },
                      { id: "NEGOTIATION", name: "Negotiation" },
                      { id: "LOST", name: "Lost" },
                      {
                        id: "CLARIFICATION_REQUESTED",
                        name: "Clarification requested",
                      },
                    ]
                  : [
                      {
                        id: "MANUAL_PRICING_REQUIRED",
                        name: "Manual pricing required",
                      },
                    ]
              }
              full
            />
            <p className="full">
              Saving updates the quotation status. Use Reply to email the
              customer.
            </p>
          </>
        )}
        {["approve", "send", "submit", "reject", "revision"].includes(kind) && (
          <div className="confirm full">
            <h3>
              {i.company} · QT-{i.num} · v{i.version}
            </h3>
            <p>
              {i.shipment.origin} → {i.shipment.destination} ·{" "}
              {money(i.sell, i.currency, true)}
            </p>
            <a className="link" href={"/api/pdf/" + i.qid} target="_blank">
              Open PDF <ArrowRight size={15} />
            </a>
            {kind === "approve" && (
              <div className="notice">
                Approval will unlock a separate send action.
              </div>
            )}
          </div>
        )}
        {["reject", "revision"].includes(kind) && (
          <Field
            label="Reason"
            name="reason"
            type="textarea"
            full
            maxLength={250}
          />
        )}
        {outgoing && (
          <div className="notice full">
            {i.sandbox || !data.live ? "Sandbox delivery · " : "Deliver to "}
            {i.email}
            {kind === "send" && (
              <div>
                Attachment · QT-{i.num}-v{i.version}.pdf
              </div>
            )}
          </div>
        )}
        {error && (
          <div className="notice warn full" role="alert">
            {error}
          </div>
        )}
        {["reply", "simulate", "follow", "acknowledge"].includes(kind) && (
          <Field
            label={kind === "simulate" ? "Customer reply (sandbox)" : "Message"}
            name="body"
            full
            type="textarea"
            rows={8}
            value={
              draft !== undefined
                ? draft
                : kind === "acknowledge"
                  ? i.ack_draft
                  : kind === "simulate"
                    ? "We accept the quotation."
                    : kind === "follow"
                      ? task?.draft
                      : i.draft || ""
            }
          />
        )}
      </div>
      <div className="footer">
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
        <button
          className={"btn " + (kind === "reject" ? "danger" : "primary")}
          disabled={
            busy || working || (real && (!data.live || !data.canDeliver))
          }
        >
          {outgoing && <Send size={15} />}
          {busy || working ? "Working…" : real ? "Review email" : labels[kind]}
        </button>
      </div>
    </form>
  );
}
