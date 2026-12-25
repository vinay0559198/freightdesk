"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Mail,
  FileText,
  ClipboardCheck,
  Clock3,
  Tags,
  Users,
  Settings as Gear,
  PanelLeft,
  Search,
  Bell,
  ChevronDown,
  ChevronRight,
  CalendarDays,
  Plus,
  FlaskConical,
  Workflow,
  Upload,
  RefreshCw,
  LogOut,
  X,
  CheckCircle2,
  AlertCircle,
  LockKeyhole,
  ArrowRight,
  Menu,
  Inbox,
} from "lucide-react";
import {
  initials,
  pretty,
  idOf,
  route,
  actual,
  matches,
} from "./shared/format.js";
import { nav, titles } from "./shared/fields.js";
import { api } from "./shared/api.js";
import {
  Badge,
  Brand,
  Modal,
  val,
  Field,
  Empty,
  SearchBox,
} from "./components/Common.jsx";
import { Dashboard } from "./components/Dashboard.jsx";
import { WorkspaceList } from "./components/WorkspaceList.jsx";
import { QuotationDetail } from "./components/QuotationDetail.jsx";
import { ActionForm } from "./components/ActionForm.jsx";
import { Settings } from "./components/Settings.jsx";
import { QuotationEditor } from "./components/QuotationEditor.jsx";
const icons = [
  LayoutDashboard,
  Mail,
  Inbox,
  FileText,
  ClipboardCheck,
  Clock3,
  Tags,
  Users,
  Gear,
];
export default function App() {
  const [data, setData] = useState(),
    [section, change] = useState(nav[0]),
    [filter, setFilter] = useState("All"),
    [period, range] = useState(30);
  const [selected, select] = useState(""),
    [start, tab] = useState(""),
    [kind, form] = useState(""),
    [record, store] = useState(),
    [busy, working] = useState(false),
    [note, notice] = useState(""),
    [error, err] = useState(""),
    [menu, drop] = useState(""),
    [q, find] = useState(""),
    [compact, collapse] = useState(false),
    [mobile, toggle] = useState(false);
  const timer = useRef(null);
  const locked = useRef(null);
  const refresh = useCallback(async () => {
    try {
      const s = await api("state");
      setData(s);
      return s;
    } catch (e) {
      if (e.status === 401) setData(null);
      else err(e.message);
    }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    const shortcut = (e) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        drop("search");
      }
      if (e.key === "Escape") drop("");
    };
    window.addEventListener("keydown", shortcut);
    return () => {
      clearInterval(t);
      window.removeEventListener("keydown", shortcut);
    };
  }, [refresh]);
  function toast(s) {
    notice(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notice(""), 4300);
  }
  function go(dest, f = "All") {
    change(dest);
    setFilter(f === "All" && dest === "Inbox" && data?.live ? "Gmail" : f);
    select("");
    form("");
    toggle(false);
    drop("");
    window.scrollTo(0, 0);
  }
  const show = (k, r) => {
    err("");
    drop("");
    locked.current = i ? { id: i.id, version: i.version, qid: i.qid } : null;
    store(r);
    form(k);
  };
  const open = (i, t = "Overview") => {
    select(i.id);
    tab(t);
    drop("");
    find("");
    form("");
  };
  const close = () => {
    err("");
    form("");
  };
  const i = data?.list.find((x) => x.id === selected);
  async function run(action, b = {}, hide = false) {
    if (busy) return;
    if (
      hide &&
      locked.current &&
      (locked.current.id !== i?.id ||
        locked.current.qid !== i?.qid ||
        locked.current.version !== i?.version)
    ) {
      close();
      err(
        "This version changed while the form was open. Review the current quotation.",
      );
      return;
    }
    working(true);
    err("");
    try {
      const result = await api("action", {
        action,
        ...(hide && locked.current
          ? locked.current
          : i
            ? { id: i.id, version: i.version, qid: i.qid }
            : {}),
        ...b,
      });
      const fresh = await refresh();
      if (hide) close();
      if (result.id && ["create", "intake"].includes(action)) {
        const x = fresh?.list.find((v) => v.id === result.id);
        if (x) open(x);
      }
      if (["simulate", "reply", "follow", "acknowledge"].includes(action))
        tab("Emails");
      if (["edit", "submit", "approve", "send", "shipment"].includes(action))
        tab("Overview");
      toast(
        result.queued
          ? "Queued in n8n · updates will appear automatically"
          : {
              approve: "Approved. Ready for the separate send action.",
              send:
                data?.live && !i?.sandbox
                  ? "Quotation sent"
                  : "Quotation sent to the sandbox outbox",
              intake: "Inbound email processed",
              edit: "Draft saved with a new PDF",
              submit: "Submitted for approval",
              simulate: "Customer reply received",
              follow: "Follow-up recorded",
              acknowledge: "Acknowledgment sent via Gmail",
              reply:
                data?.live && !i?.sandbox
                  ? "Reply sent via Gmail"
                  : "Reply recorded in sandbox",
              revision: "Revision requested",
            }[action] || "Changes saved",
      );
    } catch (e) {
      err(e.message);
      await refresh();
    } finally {
      working(false);
    }
  }
  const message =
    error || note ? (
      <div role="status" className={"toast " + (error ? "failure" : "")}>
        {error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
        {error || note}
        <button
          aria-label="Dismiss"
          onClick={() => {
            notice("");
            err("");
          }}
        >
          <X size={16} />
        </button>
      </div>
    ) : null;
  if (!data)
    return (
      <div className="login">
        {message}
        <section>
          <Brand />
          {data === undefined ? (
            <p>Opening workspace…</p>
          ) : (
            <form
              onSubmit={async (e) => {
                const values = val(e);
                try {
                  working(true);
                  await api("login", values);
                  err("");
                  await refresh();
                } catch (e) {
                  err(e.message);
                } finally {
                  working(false);
                }
              }}
            >
              <h1>Sign in</h1>
              <p>Access your freight quotation workspace.</p>
              <Field
                label="Email"
                name="email"
                type="email"
                autoComplete="username"
              />
              <Field
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
              />
              <button className="btn primary" disabled={busy}>
                Sign in <ArrowRight size={17} />
              </button>
            </form>
          )}
        </section>
      </div>
    );
  const u = data.user,
    pending = data.list.filter((x) => actual(x) === "PENDING_APPROVAL"),
    follow = data.tasks.filter((t) => t.status === "Pending"),
    alerts = data.list.filter(
      (x) =>
        [
          "PENDING_APPROVAL",
          "MANUAL_PRICING_REQUIRED",
          "RESPONSE_REVIEW_REQUIRED",
          "NEEDS_INFORMATION",
          "APPROVED",
          "NEGOTIATION",
          "ACCEPTED",
          "LOST",
          "CLARIFICATION_REQUESTED",
        ].includes(actual(x)) || follow.some((t) => t.inquiry_id === x.id),
    );
  const idx = nav.indexOf(section),
    admin = ["Administrator", "Operations Manager"].includes(u.role),
    write = admin || ["Sales Employee", "Quotation Preparer"].includes(u.role);
  return (
    <div
      className={
        "shell " + (compact ? "compact " : "") + (mobile ? "mobile" : "")
      }
    >
      {message}
      {mobile && (
        <button
          className="backdrop"
          onClick={() => toggle(false)}
          aria-label="Close menu"
        />
      )}
      <aside>
        <Brand />
        <nav>
          {nav.map((label, n) => {
            const Icon = icons[n],
              num = n === 4 ? pending.length : n === 5 ? follow.length : 0;
            return (
              <div key={label}>
                {[0, 6].includes(n) && (
                  <div className="navlabel">
                    {n === 0 ? "Workspace" : "Management"}
                  </div>
                )}
                <button
                  className={section === label ? "active" : ""}
                  title={label}
                  onClick={() => go(label)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                  {num > 0 && <em>{num}</em>}
                </button>
              </div>
            );
          })}
        </nav>
        <button className="automation" onClick={() => go("Settings")}>
          <span className="flowmark">
            <Workflow size={20} />
          </span>
          <span>
            n8n automation
            <small>
              <i style={{ background: data.online ? undefined : "#fca052" }} />
              {data.online ? "Connected" : "Offline"}
            </small>
          </span>
          <ChevronRight size={15} />
        </button>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="icon desktop"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!compact)}
          >
            <PanelLeft size={19} />
          </button>
          <button
            className="icon hamburger"
            aria-label="Open navigation"
            onClick={() => toggle(true)}
          >
            <Menu size={22} />
          </button>
          <div className="divider" />
          <button className="global" onClick={() => drop("search")}>
            <Search size={18} />
            <span>Search inquiries, quotations…</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="stretch" />
          {data.live && (
            <button
              className="sandbox gmail-label"
              title={
                data.mailbox +
                (data.autoAck
                  ? " · Automatic thank-you only. Confirm every other message."
                  : " · Confirm every message")
              }
              onClick={() => go("Settings")}
            >
              <Mail size={15} />
              Gmail · {data.autoAck ? "Auto thank-you" : "Confirm to send"}
            </button>
          )}
          {!data.live && (
            <button
              className="sandbox"
              title="Emails stay in the local outbox"
              onClick={() => go("Settings")}
            >
              <FlaskConical size={14} />
              Sandbox
            </button>
          )}
          <button
            className="icon bell"
            aria-label="Notifications"
            onClick={() => drop(menu === "bell" ? "" : "bell")}
          >
            <Bell size={19} />
            {!!alerts.length && data.config.alerts && <i />}
          </button>
          <div className="divider" />
          <button
            className="account"
            onClick={() => drop(menu === "profile" ? "" : "profile")}
          >
            <span className="avatar">{initials(u.name)}</span>
            <span>
              {u.name}
              <small>{u.role}</small>
            </span>
            <ChevronDown size={15} />
          </button>
          {["bell", "profile"].includes(menu) && (
            <>
              <button
                className="clickout"
                aria-label="Close menu"
                onClick={() => drop("")}
              />
              <div className={"popover " + menu}>
                {menu === "bell" ? (
                  <>
                    <h3>Recent notifications</h3>
                    {alerts.slice(0, 7).map((v) => (
                      <button key={v.id} onClick={() => open(v)}>
                        <div>
                          {v.company}
                          <small>
                            {idOf(v)} · {pretty(v.status)}
                          </small>
                        </div>
                        <ChevronRight size={15} />
                      </button>
                    ))}
                    {!alerts.length && <Empty />}
                  </>
                ) : (
                  <>
                    <button onClick={() => show("password")}>
                      <LockKeyhole size={16} />
                      Change password
                    </button>
                    <button
                      onClick={async () => {
                        await api("logout", {});
                        go("Dashboard");
                        setData(null);
                      }}
                    >
                      <LogOut size={16} />
                      Sign out
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </header>
        <main>
          <div className="pageheading">
            <h1>{section}</h1>
            <div className="actions">
              {!idx && (
                <div className="select period">
                  <CalendarDays size={16} />
                  <select
                    aria-label="Reporting period"
                    value={period}
                    onChange={(e) => range(Number(e.target.value))}
                  >
                    {[7, 30, 60].map((n) => (
                      <option key={n} value={n}>
                        Last {n} days
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </div>
              )}
              {idx === 1 && data.live && (
                <button
                  className="btn"
                  onClick={async () => {
                    await refresh();
                    toast("Inbox refreshed");
                  }}
                >
                  <RefreshCw size={15} />
                  Refresh
                </button>
              )}
              {idx === 1 && !data.live && write && (
                <button className="btn primary" onClick={() => show("intake")}>
                  <Mail size={17} />
                  Simulate email
                </button>
              )}
              {idx === 2 && write && (
                <button className="btn primary" onClick={() => show("create")}>
                  <Plus size={18} />
                  New inquiry
                </button>
              )}
              {[0, 3].includes(idx) && write && (
                <button className="btn primary" onClick={() => show("new")}>
                  <Plus size={18} />
                  New quotation
                </button>
              )}
              {idx === 6 && (admin || u.role === "Quotation Preparer") && (
                <>
                  <button className="btn" onClick={() => show("csv")}>
                    <Upload size={16} />
                    Import CSV
                  </button>
                  <button className="btn primary" onClick={() => show("rate")}>
                    <Plus size={17} />
                    Add rate
                  </button>
                </>
              )}
              {idx === 7 && u.role === "Administrator" && (
                <button
                  className="btn primary"
                  onClick={() => show("employee")}
                >
                  <Plus size={17} />
                  Add employee
                </button>
              )}
              {[4, 5].includes(idx) && (
                <button
                  className="btn"
                  onClick={() => {
                    refresh();
                    toast("Queue refreshed");
                  }}
                >
                  <RefreshCw size={15} />
                  Refresh
                </button>
              )}
            </div>
          </div>
          {idx === 0 ? (
            <Dashboard {...{ data, open, go, period }} />
          ) : idx === 8 ? (
            <Settings {...{ data, run, busy }} />
          ) : (
            <WorkspaceList
              key={section + filter}
              {...{ data, section, filter, setFilter, open, show }}
              viewEmail={async (m) => show("email", await api("email/" + m.id))}
            />
          )}
        </main>
      </div>
      {menu === "search" && (
        <Modal title="Search workspace" close={() => drop("")}>
          <div className="formbody">
            <SearchBox
              autoFocus
              value={q}
              onChange={find}
              placeholder="Search by customer, lane or reference"
            />
            <div className="results">
              {data.list
                .filter((x) =>
                  matches(
                    [x.company, x.email, x.num, idOf(x), route(x)].join(" "),
                    q,
                  ),
                )
                .slice(0, 10)
                .map((x) => (
                  <button key={x.id} onClick={() => open(x)}>
                    <div>
                      {x.company}
                      <small>
                        {idOf(x)} · {route(x)}
                      </small>
                    </div>
                    <Badge s={actual(x)} />
                  </button>
                ))}
              {!data.list.some((x) =>
                matches(
                  [x.company, x.email, x.num, idOf(x), route(x)].join(" "),
                  q,
                ),
              ) && <Empty />}
            </div>
          </div>
        </Modal>
      )}
      {i && (
        <QuotationDetail
          key={i.id + start}
          {...{ data, i, show, start, run, busy }}
          close={() => {
            select("");
            err("");
          }}
        />
      )}
      {kind && (
        <Modal
          title={
            kind === "email"
              ? record?.subject
              : kind === "edit" && i?.qid
                ? "Edit quotation"
                : titles[kind]
          }
          close={close}
          wide={["new", "edit", "shipment"].includes(kind)}
        >
          {kind === "email" ? (
            <div className="formbody">
              <b>{record?.sender}</b>
              <p>{record?.body}</p>
            </div>
          ) : ["new", "edit", "shipment"].includes(kind) ? (
            <QuotationEditor
              {...{ data, i, run, busy, close }}
              only={kind === "shipment"}
            />
          ) : (
            <ActionForm {...{ kind, data, i, run, close, busy, record }} />
          )}
        </Modal>
      )}
    </div>
  );
}
