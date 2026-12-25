"use client";
import { useState } from "react";
import {
  Mail,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  Filter,
} from "lucide-react";
import {
  fmt,
  date,
  money,
  initials,
  pretty,
  idOf,
  actual,
  matches,
} from "../shared/format.js";
import { nav } from "../shared/fields.js";
import {
  Badge,
  Mode,
  Lane,
  Empty,
  SearchBox,
  Table,
  Pager,
  Quotes,
} from "./Common.jsx";
export function WorkspaceList({
  data,
  section,
  filter,
  setFilter,
  open,
  show,
  viewEmail,
}) {
  const [q, search] = useState(""),
    [page, setPage] = useState(0);
  const lookup = new Map(data.list.map((i) => [i.id, i]));
  const [mail, inq, quotes, review, tasks, rates, staff] = nav
    .slice(1)
    .map((n) => n === section);
  const all = mail
    ? data.emails
    : tasks
      ? data.tasks
      : rates
        ? data.rates
        : staff
          ? data.users
          : data.list.filter(
              (i) =>
                inq ||
                (i.qid &&
                  (!review ||
                    [
                      "APPROVED",
                      "PENDING_APPROVAL",
                      "REVISION_REQUESTED",
                      "REJECTED",
                      "APPROVING",
                      "SENDING",
                      "SUBMITTING",
                    ].includes(i.status))),
            );
  const state = (i) =>
    rates
      ? i.expires < date()
        ? "Expired"
        : !i.approved_by
          ? "Pending"
          : i.starts > date()
            ? "Upcoming"
            : "Active"
      : staff
        ? i.role
        : tasks
          ? i.status
          : mail
            ? i.direction === "out"
              ? "Outgoing"
              : "Incoming"
            : actual(i);
  const options = Array.from(
    new Set([
      "All",
      ...(inq ? ["Today"] : []),
      ...(mail ? ["Responses"] : []),
      ...(data.live && (mail || inq || quotes || review)
        ? ["Gmail", ...(all.some((i) => i.sandbox) ? ["Sample"] : [])]
        : []),
      ...all.map(state),
      filter,
    ]),
  );
  const rows = all.filter((i) => {
    const x = lookup.get(i.inquiry_id) || i;
    return (
      (filter === "All" ||
        state(i) === filter ||
        (filter === "Gmail" && !i.sandbox) ||
        (filter === "Sample" && i.sandbox) ||
        (filter === "Today" && i.created_at.startsWith(date())) ||
        (filter === "Responses" &&
          i.direction === "in" &&
          i.category !== "Inquiry")) &&
      matches(
        [
          i.name,
          i.email,
          i.company,
          i.subject,
          i.sender,
          i.recipient,
          i.category,
          i.source,
          i.origin,
          i.destination,
          i.mode,
          x.company,
          x.owner,
          x.num,
          "QT-" + x.num,
          "IN-" + x.num,
          x.shipment?.origin,
          x.shipment?.destination,
          x.shipment?.mode,
        ].join(" "),
        q,
      )
    );
  });
  const slice = rows.slice(page * 12, page * 12 + 12);
  return (
    <section className="panel">
      <div className="listbar">
        <SearchBox
          value={q}
          onChange={(v) => {
            search(v);
            setPage(0);
          }}
          placeholder={"Search " + section.toLowerCase() + "…"}
        />
        <div className="select">
          <Filter size={15} />
          <select
            value={filter}
            aria-label="Filter records"
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            {options.map((k) => (
              <option key={k} value={k}>
                {k === "All"
                  ? "All " + (mail ? "messages" : staff ? "roles" : "statuses")
                  : k.includes("_")
                    ? pretty(k)
                    : k}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
        <span className="muted">{rows.length} records</span>
      </div>
      {!slice.length ? (
        mail && data.live && !all.length && !q ? (
          <div className="gmail-empty">
            <Mail size={26} />
            <h2>Waiting for your first freight request</h2>
            <p>
              Send a new email from another address to <b>{data.mailbox}</b>{" "}
              with the subject <b>Freight quotation request</b>. Gmail checks
              every minute.
            </p>
            <p>
              {data.autoAck ? "A thank-you goes out automatically. " : ""}Review
              the shipment in Inquiries, enter pricing and submit the quotation
              for approval. Only you can confirm delivery.
            </p>
          </div>
        ) : rates && data.live && !all.length ? (
          <Empty text="Add and approve a rate for automatic pricing, or enter prices on each inquiry." />
        ) : (
          <Empty />
        )
      ) : mail ? (
        <Table
          heads={[
            "Contact",
            "Subject",
            "Category",
            "Inquiry",
            "Owner",
            "Status",
            "Date",
          ]}
        >
          {slice.map((m) => {
            const x = lookup.get(m.inquiry_id),
              out = m.direction === "out",
              Icon = out ? ArrowUpRight : ArrowDownLeft;
            return (
              <tr
                key={m.id}
                onClick={() => (x ? open(x, "Emails") : viewEmail(m))}
              >
                <td>
                  <button className="inline customer">
                    <Icon className={out ? "violet" : "bluetext"} size={16} />
                    {m.company}{" "}
                    {data.live && (
                      <small>{m.sandbox ? "Sample" : "Gmail"}</small>
                    )}
                  </button>
                  <small>{out ? m.recipient : m.sender}</small>
                </td>
                <td className="truncatecell">{m.subject}</td>
                <td>{m.category}</td>
                <td>{x ? "IN-" + x.num : "—"}</td>
                <td>{x?.owner || "—"}</td>
                <td>{x && <Badge s={actual(x)} />}</td>
                <td>{fmt(m.created_at, true)}</td>
              </tr>
            );
          })}
        </Table>
      ) : rates ? (
        <Table
          heads={[
            "Source",
            "Lane",
            "Mode",
            "Equipment",
            "Freight",
            "Surcharge",
            "Valid until",
            "Status",
            "",
          ]}
        >
          {slice.map((r) => (
            <tr key={r.id}>
              <td>{r.source}</td>
              <td>
                <Lane i={{ shipment: r }} />
              </td>
              <td>
                <Mode mode={r.mode} />
              </td>
              <td>{r.equipment || "—"}</td>
              <td>{money(r.base, r.currency, true)}</td>
              <td>{money(r.extra, r.currency, true)}</td>
              <td>{fmt(r.expires)}</td>
              <td>
                <Badge
                  s={
                    state(r) === "Active" ? "APPROVED" : state(r).toUpperCase()
                  }
                />
              </td>
              <td>
                {state(r) === "Pending" && (
                  <button
                    className="link"
                    onClick={() => show("approveRate", r)}
                  >
                    Approve
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      ) : staff ? (
        <Table
          heads={["Name", "Work email", "Role", "Open inquiries", "Access", ""]}
        >
          {slice.map((u) => (
            <tr key={u.id}>
              <td>
                <div className="inline">
                  <span className="avatar">{initials(u.name)}</span>
                  {u.name}
                </div>
              </td>
              <td>{u.email}</td>
              <td>{u.role}</td>
              <td>
                {
                  data.list.filter(
                    (i) =>
                      i.owner_id === u.id &&
                      !["ACCEPTED", "LOST", "EXPIRED", "REJECTED"].includes(
                        actual(i),
                      ),
                  ).length
                }
              </td>
              <td>{u.active ? "Enabled" : "Disabled"}</td>
              <td>
                {u.id !== data.user.id &&
                  data.user.role === "Administrator" && (
                    <button
                      className="link"
                      onClick={() => show("employee", u)}
                    >
                      Manage
                    </button>
                  )}
              </td>
            </tr>
          ))}
        </Table>
      ) : tasks ? (
        <Table
          heads={[
            "Quotation",
            "Customer",
            "Route",
            "Owner",
            "Follow-up due",
            "Status",
            "",
          ]}
        >
          {slice.map((t) => {
            const x = lookup.get(t.inquiry_id);
            return (
              <tr key={t.id} onClick={() => open(x)}>
                <td>
                  <button className="link">{idOf(x)}</button>
                </td>
                <td>{x.company}</td>
                <td>
                  <Lane i={x} />
                </td>
                <td>{x.owner}</td>
                <td>{fmt(t.due, true)}</td>
                <td>{t.status}</td>
                <td>
                  <ChevronRight size={16} />
                </td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <Quotes list={slice} open={open} inquiries={inq} review={review} />
      )}
      <Pager page={page} set={setPage} total={rows.length} />
    </section>
  );
}
