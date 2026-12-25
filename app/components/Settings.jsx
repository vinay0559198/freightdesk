"use client";
import { ArrowRight } from "lucide-react";
import { fmt } from "../shared/format.js";
import { val, Field } from "./Common.jsx";
export function Settings({ data, run, busy }) {
  const c = data.config;
  return (
    <div className="settings">
      <form
        className="panel pad"
        onSubmit={(e) => {
          const b = val(e);
          run("config", { ...b, alerts: b.alerts === "on" });
        }}
      >
        <h2>Company & pricing</h2>
        <div className="fields">
          {[
            ["Company name", "company"],
            ["Default currency", "currency"],
            ["Markup (%)", "markup"],
            ["Validity (days)", "validity"],
            ["Manager threshold (nominal)", "threshold"],
            ["Follow-up after (days)", "followDays"],
            ["Payment terms", "payment"],
            ["Service scope", "scope"],
            ["Exclusions", "exclusions"],
            ["Commercial terms", "terms"],
            ["Acknowledgment template", "ack"],
          ].map(([label, k], n) => (
            <Field
              key={k}
              label={label}
              name={k}
              value={c[k]}
              type={n > 1 && n < 6 ? "number" : n === 10 ? "textarea" : "text"}
              full={n >= 8}
            />
          ))}
        </div>
        <label className="check">
          <input type="checkbox" defaultChecked={c.alerts} name="alerts" />
          Show notification indicator
        </label>
        <button
          className="btn primary"
          disabled={busy || data.user.role !== "Administrator"}
        >
          Save settings
        </button>
      </form>
      <div>
        <section className="panel pad">
          <h2>Automation</h2>
          {data.live && (
            <div className="notice">
              <b>{data.mailbox}</b>
              <p>
                {data.autoAck
                  ? "Only the first thank-you is automatic. Quotations need employee approval and your confirmation. You confirm all other replies."
                  : "Each outgoing email requires confirmation by the mailbox owner."}
              </p>
            </div>
          )}
          <p>Delivery · {data.live ? "Gmail with confirmation" : "Sandbox"}</p>
          {data.model?.type === "ollama" ? (
            <div className={"notice" + (data.model.ready ? "" : " warn")}>
              <b>Local AI · Ollama</b>
              <p>
                {data.model.name} ·{" "}
                {data.model.ready ? "Connected" : "Unavailable"}
              </p>
              <p>
                {data.model.ready
                  ? "Classifies email, extracts shipment details and drafts follow-ups on this Mac."
                  : "Open Ollama on this Mac. FreightDesk will use local rules until the model is available."}
              </p>
            </div>
          ) : (
            <p>Extraction · {data.ai ? "OpenAI" : "Local field parser"}</p>
          )}
          <p>Database · PostgreSQL</p>
          <a
            className="link"
            href="http://localhost:5678/workflow/FreightDeskDemo1"
            target="_blank"
          >
            Open n8n workflow <ArrowRight size={15} />
          </a>
        </section>
        <section className="panel pad">
          <h2>Workflow log</h2>
          {data.jobs.slice(0, 8).map((j) => (
            <p key={j.id}>
              {j.kind} · {j.status}{" "}
              {j.status === "Queued" && (
                <button
                  className="link"
                  onClick={() => run("retry", { job: j.id })}
                >
                  Retry
                </button>
              )}
            </p>
          ))}
          {data.logs.slice(0, 10).map((l, n) => (
            <p key={n}>
              #{l.execution} · {l.event}{" "}
              <small>{fmt(l.created_at, true)}</small>
              {l.detail}
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}
