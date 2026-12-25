"use client";
import { useEffect, useState } from "react";
import {
  FileText,
  Send,
  Reply,
  Paperclip,
  Pencil,
  Check,
  ArrowUpRight,
} from "lucide-react";
import { fmt, money, idOf, calc, actual } from "../shared/format.js";
import { shipments } from "../shared/fields.js";
import { api } from "../shared/api.js";
import { Badge, Mode, Lane, Modal, Empty } from "./Common.jsx";
export function QuotationDetail({ data, i, close, show, start, run, busy }) {
  const [tab, set] = useState(start || "Overview"),
    [d, load] = useState(),
    [error, err] = useState("");
  useEffect(() => {
    let stop = false;
    api("detail/" + i.id)
      .then((r) => !stop && load(r))
      .catch((e) => err(e.message));
    return () => {
      stop = true;
    };
  }, [i.id, i.updated_at, data]);
  const q = i.qid,
    pending = i.status === "PENDING_APPROVAL",
    approved = i.status === "APPROVED",
    task = data.tasks.find((t) => t.inquiry_id === i.id);
  const canEdit = ![
    "SUBMITTING",
    "APPROVING",
    "SENDING",
    "RECEIVED",
    "ACKNOWLEDGED",
    "ACCEPTED",
    "LOST",
    "DELIVERY_REVIEW",
  ].includes(i.status);
  const role = data.user.role,
    boss = ["Operations Manager", "Administrator"].includes(role),
    canReview = boss || role === "Quotation Approver",
    write = boss || ["Sales Employee", "Quotation Preparer"].includes(role),
    contact =
      (boss || role === "Sales Employee") &&
      (i.sandbox || (data.live && data.canDeliver));
  const decision = d?.history.find(
    (v) =>
      ["Revision requested", "Quotation rejected"].includes(v.event) &&
      v.quotation_id === q,
  );
  return (
    <Modal
      title={idOf(i) + (q ? "  ·  Version " + i.version : "")}
      close={close}
      drawer
    >
      <div className="infotop">
        <div className="row">
          <h2>{i.company}</h2>
          <div className="inline">
            {data.live && (
              <span className="tag">{i.sandbox ? "Sample" : "Gmail"}</span>
            )}
            <Badge s={actual(i)} />
          </div>
        </div>
        <div className="inline">
          <Lane i={i} />
          <Mode mode={i.shipment.mode} />
        </div>
        {q && (
          <div className="totals">
            {[
              "Total cost",
              "Selling price",
              "Gross profit",
              "Gross margin",
            ].map((t, k) => (
              <div key={t}>
                {t}
                <b>
                  {k === 3
                    ? calc(i)
                    : money(
                        [i.cost, i.sell, i.sell - i.cost][k],
                        i.currency,
                        true,
                      )}
                </b>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="tabs">
        {["Overview", ...(q ? ["PDF preview"] : []), "Emails", "Activity"].map(
          (k) => (
            <button
              className={tab === k ? "selected" : ""}
              key={k}
              onClick={() => set(k)}
            >
              {k}
              {k === "Emails" && d ? " (" + d.emails.length + ")" : ""}
            </button>
          ),
        )}
      </div>
      <div className="detailbody" key={tab}>
        {error && <p>{error}</p>}
        {contact &&
          i.ack_draft &&
          !i.sandbox &&
          ["Overview", "Emails"].includes(tab) && (
            <div className="notice row">
              Acknowledgment draft · unsent
              <button className="link" onClick={() => show("acknowledge")}>
                Review draft
              </button>
            </div>
          )}
        {tab === "Overview" && (
          <>
            {i.status === "MANUAL_PRICING_REQUIRED" && (
              <div className="notice">
                Shipment details are ready. Choose <b>Prepare quotation</b> to
                enter your costs and selling price, then submit the PDF for
                approval.
              </div>
            )}
            {i.status === "APPROVED" && !i.sandbox && (
              <div className="notice">
                Approved. The PDF stays here until the mailbox owner reviews and
                confirms the email.
              </div>
            )}
            {i.shipment.missing?.length > 0 && (
              <div className="notice warn">
                Missing information · {i.shipment.missing.join(", ")}
              </div>
            )}
            {i.shipment.warnings?.map((w) => (
              <div className="notice warn" key={w}>
                {w}
              </div>
            ))}
            {decision && (
              <div className="notice warn">
                {decision.event} · {decision.detail}
              </div>
            )}
            {i.status === "RESPONSE_REVIEW_REQUIRED" && (
              <div className="notice warn">
                Check the latest email before updating the outcome.{" "}
                {canReview && (
                  <button className="link" onClick={() => show("resolve")}>
                    Review decision
                  </button>
                )}
              </div>
            )}
            {actual(i) === "EXPIRED" && (
              <div className="notice warn">
                This quotation has expired. Revise pricing and validity before
                submitting again.
              </div>
            )}
            {task && (
              <div className="notice row">
                Follow-up · {fmt(task.due)}
                {!contact ? null : task.status === "Pending" ? (
                  <button className="link" onClick={() => show("follow")}>
                    Review draft
                  </button>
                ) : (
                  task.status === "Scheduled" && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => run("draftFollow")}
                    >
                      Draft now
                    </button>
                  )
                )}
              </div>
            )}
            <section className="sub">
              <div className="row">
                <h3>Customer</h3>
                {canReview && (
                  <button className="link" onClick={() => show("assign")}>
                    Reassign
                  </button>
                )}
              </div>
              <div className="facts">
                <div>
                  Contact<b>{i.name}</b>
                </div>
                <div>
                  Recipient<b>{i.email}</b>
                </div>
                <div>
                  Assigned to<b>{i.owner}</b>
                </div>
                <div>
                  Received<b>{fmt(i.created_at, true)}</b>
                </div>
              </div>
            </section>
            <section className="sub">
              <div className="row">
                <h3>Shipment details</h3>
                {canEdit && write && !q && (
                  <button
                    className="link"
                    onClick={() => show(q ? "edit" : "shipment")}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                )}
              </div>
              <div className="facts">
                {shipments
                  .filter(([, k]) => i.shipment[k])
                  .map(([label, k]) => (
                    <div key={k}>
                      {label}
                      <b>{i.shipment[k]}</b>
                    </div>
                  ))}
              </div>
            </section>
            {q && (
              <section className="sub">
                <div className="row">
                  <h3>Pricing & terms</h3>
                  <button className="link" onClick={() => set("PDF preview")}>
                    <FileText size={15} />
                    View PDF
                  </button>
                </div>
                <div className="fees">
                  <div>
                    Charge<span>Cost</span>
                    <span>Sell</span>
                  </div>
                  {i.details.lines.map((l, k) => (
                    <div key={k}>
                      {l.label}
                      <span>{money(l.cost, i.currency, true)}</span>
                      <span>{money(l.sell, i.currency, true)}</span>
                    </div>
                  ))}
                </div>
                <div className="facts">
                  {[
                    ["Rate source", i.details.source],
                    ["Quote valid until", fmt(i.valid_until)],
                    ["Rate valid until", i.rate_expiry && fmt(i.rate_expiry)],
                    ["Prepared by", i.preparer],
                    ["Payment", i.details.payment],
                    ["Verified transit", i.details.transit],
                    ["Commercial terms", i.details.terms],
                    ["Scope", i.details.scope],
                    ["Exclusions", i.details.exclusions],
                    [
                      "Approved by",
                      data.users.find((u) => u.id === i.approved_by)?.name,
                    ],
                  ]
                    .filter((x) => x[1])
                    .map(([label, v]) => (
                      <div key={label}>
                        {label}
                        <b>{v}</b>
                      </div>
                    ))}
                </div>
              </section>
            )}
            {i.summary && (
              <section className="sub">
                <h3>Inquiry summary</h3>
                <p>{i.summary}</p>
                {i.shipment.extractedBy && (
                  <small>Extraction · {i.shipment.extractedBy}</small>
                )}
              </section>
            )}
          </>
        )}
        {tab === "PDF preview" && (
          <>
            <div className="row">
              <h3>
                QT-{i.num} · v{i.version}
              </h3>
              <a className="link" href={"/api/pdf/" + q} target="_blank">
                Open PDF <ArrowUpRight size={16} />
              </a>
            </div>
            <iframe
              title="Quotation PDF"
              src={"/api/pdf/" + q + "#toolbar=0&view=FitH"}
            />
            {d?.versions.map((v) => (
              <p key={v.id}>
                <a className="link" target="_blank" href={"/api/pdf/" + v.id}>
                  Version {v.version} · {fmt(v.created_at, true)} ·{" "}
                  {money(v.sell, v.currency)}
                </a>
              </p>
            ))}
          </>
        )}
        {tab === "Emails" && (
          <>
            <div className="row">
              <h3>Conversation</h3>
              <div className="inline">
                {!data.live && !!d?.emails.length && write && (
                  <button className="btn" onClick={() => show("simulate")}>
                    Simulate reply
                  </button>
                )}
                {contact && (
                  <button className="btn" onClick={() => show("reply")}>
                    <Reply size={15} />
                    Reply
                  </button>
                )}
              </div>
            </div>
            {d?.emails.length === 0 && <Empty text="No emails yet" />}
            {d?.emails.map((m) => (
              <section className="sub mail" key={m.id}>
                <div className="row">
                  <strong>{m.direction === "out" ? "You" : i.name}</strong>
                  <small>{fmt(m.created_at, true)}</small>
                </div>
                <small>
                  {m.sender} → {m.recipient} · {m.result}
                </small>
                <h3>{m.subject}</h3>
                <div className="inline">
                  <span className="tag">{m.category}</span>
                </div>
                <p>{m.body}</p>
                {m.category === "Quotation" && m.quotation_id && (
                  <a
                    className="link"
                    href={"/api/pdf/" + m.quotation_id}
                    target="_blank"
                  >
                    <Paperclip size={15} />
                    Quotation PDF
                  </a>
                )}
                {d.docs
                  .filter((v) => v.email_id === m.id)
                  .map((v) => (
                    <a
                      className="link"
                      href={"/api/attachment/" + v.id}
                      key={v.id}
                    >
                      <Paperclip size={14} />
                      {v.filename}
                    </a>
                  ))}
                {m.summary && <div className="notice">{m.summary}</div>}
              </section>
            ))}
          </>
        )}
        {tab === "Activity" && (
          <>
            <div className="timeline">
              {d?.history.map((v) => (
                <div key={v.id}>
                  <b>{v.event}</b>
                  <span>
                    {v.name || "Automation"} · {fmt(v.created_at, true)}{" "}
                    {v.execution && " · #" + v.execution}
                  </span>
                  {v.detail && <p>{v.detail}</p>}
                </div>
              ))}
            </div>
            {d?.logs.length > 0 && (
              <section className="sub">
                <h3>Workflow executions</h3>
                {d?.logs.map((v, n) => (
                  <p key={n}>
                    #{v.execution} · {v.event} · {fmt(v.created_at, true)}{" "}
                    {v.detail}
                  </p>
                ))}
              </section>
            )}
          </>
        )}
      </div>
      <div className="footer">
        {tab === "Emails" &&
          canReview &&
          i.status === "RESPONSE_REVIEW_REQUIRED" && (
            <button className="btn" onClick={() => show("resolve")}>
              <Check size={15} />
              Review decision
            </button>
          )}
        {pending && canReview && (
          <>
            <button className="btn redtext" onClick={() => show("reject")}>
              Reject
            </button>
            <button className="btn" onClick={() => show("revision")}>
              Request revision
            </button>
          </>
        )}
        {contact && i.status === "NEEDS_INFORMATION" && (
          <button className="btn" onClick={() => show("reply")}>
            Request information
          </button>
        )}
        {canEdit && write && (
          <button
            className={"btn " + (!q ? "primary" : "")}
            onClick={() => show("edit")}
          >
            <Pencil size={15} />
            {q ? "Edit" : "Prepare quotation"}
          </button>
        )}
        {pending && canReview && (
          <button
            className="btn primary"
            disabled={actual(i) === "EXPIRED"}
            onClick={() => show("approve")}
          >
            <Check size={16} />
            Approve
          </button>
        )}
        {approved && contact && (
          <button
            className="btn primary"
            disabled={actual(i) === "EXPIRED"}
            onClick={() => show("send")}
          >
            <Send size={16} />
            Send quotation
          </button>
        )}
        {i.status === "QUOTATION_DRAFT" && write && (
          <button
            className="btn primary"
            disabled={actual(i) === "EXPIRED"}
            onClick={() => show("submit")}
          >
            Submit for approval
          </button>
        )}
        {i.sent_at && contact && (
          <button className="btn primary" onClick={() => show("reply")}>
            <Reply size={16} />
            Reply
          </button>
        )}
      </div>
    </Modal>
  );
}
