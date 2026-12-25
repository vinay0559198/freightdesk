"use client";
import { useState } from "react";
import { Plus, Trash2, FileText } from "lucide-react";
import { date, money } from "../shared/format.js";
import { modes, shipments } from "../shared/fields.js";
import { val, Field } from "./Common.jsx";
export function QuotationEditor({ i, data, run, busy, only, close }) {
  const c = data.config;
  const [s, set] = useState(i?.shipment || { mode: "Ocean", quantity: 1 }),
    [cur, currency] = useState(i?.currency || c.currency),
    [lines, update] = useState(
      i?.details?.lines || [{ label: "Base freight", cost: "", sell: "" }],
    ),
    [until, expiry] = useState(
      i?.valid_until >= date() ? i.valid_until : date(c.validity),
    );
  const [source, choose] = useState(i?.rate_id || null);
  const rate = data.rates.find(
    (r) =>
      r.approved_by &&
      r.starts <= date() &&
      r.expires >= date() &&
      ["origin", "destination", "mode", "equipment"].every(
        (k) => (s[k] || "").toLowerCase() === (r[k] || "").toLowerCase(),
      ),
  );
  const sum = (k) => lines.reduce((t, l) => t + Number(l[k] || 0), 0);
  const sell = sum("sell"),
    cost = sum("cost");
  function prices() {
    choose(rate.id);
    update(
      [rate.base, rate.extra]
        .map((x, n) => {
          const v = Math.round(x * 100 * (Number(s.quantity) || 1));
          return {
            label: n ? "Carrier surcharges" : "Base freight",
            cost: v / 100,
            sell: Math.round(v * (1 + c.markup / 100)) / 100,
          };
        })
        .filter((l) => l.cost),
    );
    currency(rate.currency);
    expiry([rate.expires, date(c.validity)].sort()[0]);
  }
  const allowed =
    !i ||
    !i.qid ||
    [
      "PENDING_APPROVAL",
      "APPROVED",
      "SENT",
      "NEGOTIATION",
      "REJECTED",
      "REVISION_REQUESTED",
      "QUOTATION_DRAFT",
      "CLARIFICATION_REQUESTED",
      "RESPONSE_REVIEW_REQUIRED",
    ].includes(i.status);
  return (
    <form
      onSubmit={(e) =>
        run(
          !i ? "create" : only ? "shipment" : "edit",
          {
            ...val(e),
            rateId:
              rate && rate.id === source && cur === rate.currency
                ? source
                : null,
            lines: only ? undefined : lines,
          },
          true,
        )
      }
    >
      <div className="formbody">
        {!i ? (
          <>
            <h3>Customer</h3>
            <div className="fields three">
              <Field label="Company" name="company" />
              <Field label="Contact name" name="name" />
              <Field label="Email address" name="email" type="email" />
            </div>
          </>
        ) : (
          <div className="notice">
            {i.company} · {i.email}
            {i.qid && (
              <div>
                Saving creates version {i.version + 1}. A new approval will be
                required.
              </div>
            )}
          </div>
        )}
        <h3>Shipment</h3>
        <div className="fields three">
          {shipments.map(([label, k], n) => (
            <Field
              key={k}
              label={label}
              name={k}
              options={k === "mode" ? modes : null}
              type={k === "quantity" ? "number" : "text"}
              value={s[k]}
              min={k === "quantity" ? 1 : undefined}
              onChange={(e) => set({ ...s, [k]: e.target.value })}
              optional={only || n > 5 || (n === 3 && s.mode !== "Ocean")}
              full={k === "requirements"}
            />
          ))}
        </div>
        {!only && (
          <>
            <div className="row">
              <h3>Charges</h3>
              <select
                aria-label="Currency"
                name="currency"
                value={cur}
                onChange={(e) => currency(e.target.value)}
              >
                {Array.from(
                  new Set([
                    cur,
                    c.currency,
                    "USD",
                    "EUR",
                    "INR",
                    "GBP",
                    "AED",
                    "CAD",
                    "SGD",
                    "AUD",
                    "CNY",
                    "JPY",
                  ]),
                ).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </div>
            {rate && (
              <div className="notice row">
                {rate.source} · {money(rate.base + rate.extra, rate.currency)}{" "}
                per unit + {c.markup}% markup
                <button type="button" className="link" onClick={prices}>
                  Apply rate
                </button>
              </div>
            )}
            {lines.map((l, k) => (
              <div className="charge" key={k}>
                {["label", "cost", "sell"].map((key, n) => (
                  <Field label={["Description", "Cost", "Sell"][n]} key={key}>
                    <input
                      required
                      type={n ? "number" : "text"}
                      step=".01"
                      min={0}
                      maxLength={54}
                      value={l[key]}
                      onChange={(e) =>
                        update(
                          lines.map((v, t) =>
                            t === k ? { ...l, [key]: e.target.value } : v,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove charge"
                  disabled={lines.length === 1}
                  onClick={() => update(lines.filter((_, t) => t !== k))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="link"
              disabled={lines.length >= 8}
              onClick={() =>
                update([...lines, { label: "Surcharge", cost: "", sell: "" }])
              }
            >
              <Plus size={15} /> Add charge
            </button>
            <div className="totals">
              {["Cost", "Selling price", "Gross profit", "Gross margin"].map(
                (v, n) => (
                  <div key={v}>
                    {v}
                    <b>
                      {n === 3
                        ? (sell ? ((sell - cost) * 100) / sell : 0).toFixed(1) +
                          "%"
                        : money([cost, sell, sell - cost][n], cur, true)}
                    </b>
                  </div>
                ),
              )}
            </div>
            <div className="fields">
              <Field label="Valid until" name="valid_until">
                <input
                  name="valid_until"
                  type="date"
                  required
                  min={date()}
                  value={until}
                  onChange={(e) => expiry(e.target.value)}
                />
              </Field>
              {[
                ["Payment terms", "payment"],
                ["Scope", "scope"],
                ["Exclusions", "exclusions"],
                ["Commercial terms", "terms"],
              ].map(([label, k]) => (
                <Field
                  label={label}
                  name={k}
                  key={k}
                  full={k === "terms"}
                  value={i?.details?.[k] || c[k]}
                />
              ))}
            </div>
          </>
        )}
      </div>
      <div className="footer">
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" disabled={!allowed || busy}>
          {only ? (
            "Save shipment"
          ) : (
            <>
              <FileText size={16} />
              Save draft & generate PDF
            </>
          )}
        </button>
      </div>
    </form>
  );
}
