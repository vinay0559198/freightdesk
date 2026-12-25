"use client";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Ship,
  Plane,
  Truck,
  TrainFront,
  ArrowRight,
  ChevronRight,
  Search,
  X,
  PackageOpen,
  Boxes,
} from "lucide-react";
import { fmt, money, pretty, idOf, calc, actual } from "../shared/format.js";
const map = {
  PENDING_APPROVAL: ["Pending approval", "orange"],
  ACKNOWLEDGED: ["Acknowledged", "blue"],
  APPROVED: ["Approved", "green"],
  QUOTATION_DRAFT: ["Draft", "gray"],
  SENT: ["Sent", "blue"],
  ACCEPTED: ["Accepted", "green"],
  NEGOTIATION: ["Negotiation", "purple"],
  REJECTED: ["Rejected", "red"],
  LOST: ["Lost", "red"],
  NEEDS_INFORMATION: ["Needs info", "orange"],
  MANUAL_PRICING_REQUIRED: ["Needs pricing", "purple"],
  RESPONSE_REVIEW_REQUIRED: ["Review reply", "orange"],
  EXPIRED: ["Expired", "gray"],
  REVISION_REQUESTED: ["Revision requested", "red"],
};
export function Badge({ s }) {
  const [label, color] = map[s] || [pretty(s), "blue"];
  return (
    <span className={"badge " + color}>
      <i />
      {label}
    </span>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 38 36" width="37" height="36" fill="none" aria-hidden>
        <path d="M2 5.5 36 5.5 30.5 13 7.5 13Z" fill="#639cff" />
        <path d="M7.5 16 28 16 22.5 23.5H13Z" fill="#3478ff" />
        <path d="M13 26.5H20.5L16.75 32Z" fill="#82baff" />
      </svg>
      FreightDesk
    </div>
  );
}
export function Mode({ mode }) {
  const Icon =
    { Ocean: Ship, Air: Plane, Road: Truck, Rail: TrainFront }[mode] || Boxes;
  return (
    <span className="inline">
      <Icon size={16} />
      {mode || "TBC"}
    </span>
  );
}
export function Lane({ i }) {
  return (
    <span className="inline route">
      {i.shipment.origin || "TBC"}
      <ArrowRight size={14} />
      {i.shipment.destination || "TBC"}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  drawer = false,
}) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          aria-describedby={undefined}
          className={
            "modal " + (wide ? "wide " : "") + (drawer ? "drawer" : "")
          }
        >
          <div className="modalhead">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon" aria-label="Close">
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export const val = (e) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
export function Field({
  label,
  name,
  type = "text",
  value,
  options,
  optional = false,
  selectPrompt,
  full = false,
  placeholder,
  children,
  ...props
}) {
  const p = {
    name,
    required: !optional,
    defaultValue: value ?? "",
    placeholder,
    ...props,
  };
  return (
    <label className={full ? "full" : ""}>
      <span>{label}</span>
      {children ||
        (options ? (
          <select {...p}>
            {selectPrompt ? (
              <option value="" disabled>
                {selectPrompt}
              </option>
            ) : (
              optional && <option value="">Not specified</option>
            )}
            {options.map((o) => (
              <option key={o.id || o} value={o.id || o}>
                {o.name || o}
              </option>
            ))}
          </select>
        ) : type === "textarea" ? (
          <textarea rows={5} {...p} />
        ) : (
          <input type={type} {...p} />
        ))}
    </label>
  );
}
export function Empty({ text = "No matching records" }) {
  return (
    <div className="empty">
      <PackageOpen size={28} />
      {text}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  autoFocus,
  placeholder = "Search…",
}) {
  return (
    <div className="searchbox">
      <Search size={16} />
      <input
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button aria-label="Clear search" onClick={() => onChange("")}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export function Table({ heads, children }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {heads.map((h, k) => (
              <th key={k}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Pager({ total, page, set, size = 12 }) {
  return total > size ? (
    <div className="pager">
      <span>
        {page * size + 1}–{Math.min((page + 1) * size, total)} of {total}
      </span>
      <button disabled={!page} onClick={() => set(page - 1)}>
        Previous
      </button>
      <button
        disabled={(page + 1) * size >= total}
        onClick={() => set(page + 1)}
      >
        Next
      </button>
    </div>
  ) : null;
}
export function Quotes({
  list,
  open,
  inquiries = false,
  short = false,
  review = false,
}) {
  if (!list.length) return <Empty />;
  return (
    <Table
      heads={[
        inquiries ? "Inquiry" : "Quotation ID",
        "Customer",
        "Route",
        "Mode",
        inquiries ? "Assigned to" : "Amount",
        ...(review ? ["Margin"] : []),
        "Status",
        ...(!short ? [inquiries ? "Received" : "Valid until"] : []),
        "",
      ]}
    >
      {list.map((i) => (
        <tr key={i.id} onClick={() => open(i)}>
          <td>
            <button className="link">
              {inquiries ? "IN-" + i.num : idOf(i)}
            </button>
          </td>
          <td className="customer">
            {i.company}
            {i.sandbox && <small>Sample</small>}
          </td>
          <td>
            <Lane i={i} />
          </td>
          <td>
            <Mode mode={i.shipment.mode} />
          </td>
          <td className="amount">
            {inquiries
              ? i.owner
              : i.sell
                ? money(i.sell, i.currency, true)
                : "—"}
          </td>
          {review && <td>{calc(i)}</td>}
          <td>
            <Badge s={actual(i)} />
          </td>
          {!short && <td>{fmt(inquiries ? i.created_at : i.valid_until)}</td>}
          <td>
            <ChevronRight size={16} />
          </td>
        </tr>
      ))}
    </Table>
  );
}
