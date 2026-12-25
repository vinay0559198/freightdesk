"use client";
import { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Inbox,
  ArrowUpRight,
  ArrowDownRight,
  Send,
  Wallet,
  ClipboardCheck,
  Clock3,
  MailQuestion,
  Calculator,
  TrendingUp,
} from "lucide-react";
import { date, money, actual } from "../shared/format.js";
import { Quotes } from "./Common.jsx";
function path(points) {
  return points.reduce((p, [x, y], k) => {
    if (!k) return "M" + x + "," + y;
    const [x0, y0] = points[k - 1],
      mid = (x - x0) * 0.42;
    return (
      p +
      " C" +
      (x0 + mid) +
      "," +
      y0 +
      " " +
      (x - mid) +
      "," +
      y +
      " " +
      x +
      "," +
      y
    );
  }, "");
}
const colors = ["#2869f6", "#8059ed", "#0ca889", "#ea9121"];
function Spark({ series, n }) {
  const min = Math.min(...series),
    h = Math.max(0.00001, Math.max(...series) - min);
  const pts = series.map((a, k) => [
    (k * 96) / (series.length - 1),
    32 - ((a - min) / h) * 27,
  ]);
  const d = path(pts),
    c = colors[n];
  return (
    <svg className="spark" viewBox="0 0 96 40" preserveAspectRatio="none">
      <defs>
        <linearGradient id={"sp" + n} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={c} stopOpacity=".22" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + " L96 40 H0Z"} fill={"url(#sp" + n + ")"} />
      <path
        d={d}
        stroke={c}
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}
function Chart({ data, labels }) {
  const [hover, setHover] = useState(-1),
    [hidden, setHidden] = useState(-1);
  const max = Math.max(4, Math.ceil(Math.max(...data.flat()) / 4 / 5) * 20);
  const width = 640,
    h = 172;
  const pts = data.map((series) =>
    series.map((a, k) => [
      (k * width) / (series.length - 1),
      h - (a / max) * h,
    ]),
  );
  const cols = ["#2563eb", "#19b6a0"];
  const titles = ["Inquiries", "Quotations sent"];
  const n = labels.length - 1;
  return (
    <section className="panel chart">
      <div className="panelhead">
        <h2>Quotation activity</h2>
        <div className="legend">
          {titles.map((v, k) => (
            <button
              key={v}
              onClick={() => setHidden(hidden === k ? -1 : k)}
              style={{ opacity: hidden === k ? 0.45 : 1 }}
            >
              <i style={{ background: cols[k] }} />
              {v}
            </button>
          ))}
        </div>
      </div>
      <div
        className="plot"
        onMouseLeave={() => setHover(-1)}
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(
              0,
              Math.min(n, Math.round(((e.clientX - b.left) / b.width) * n)),
            ),
          );
        }}
      >
        {[0, 1, 2, 3, 4].map((v) => (
          <div key={v} style={{ top: v * 25 + "%" }} className="gridline">
            <span>{(max * (4 - v)) / 4}</span>
          </div>
        ))}
        <svg viewBox={"0 0 " + width + " " + h} preserveAspectRatio="none">
          <defs>
            <linearGradient x1="0" y1="0" x2="0" y2="1" id="area">
              <stop stopColor="#4986ff" stopOpacity=".2" />
              <stop offset="1" stopColor="#4986ff" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {pts.map(
            (p, k) =>
              hidden !== k && (
                <g key={k}>
                  {!k && <path d={path(p) + " V172 H0Z"} fill="url(#area)" />}
                  <path
                    d={path(p)}
                    stroke={cols[k]}
                    strokeWidth="2.6"
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    fill="none"
                  />
                </g>
              ),
          )}
        </svg>
        {[
          ...new Set(
            Array.from({ length: Math.min(7, n + 1) }, (_, k) =>
              Math.round((k * n) / Math.min(6, n)),
            ),
          ),
        ].map((k) => (
          <span
            key={k}
            className="xlabel"
            style={{ left: (k / n) * 100 + "%" }}
          >
            {labels[k]}
          </span>
        ))}
        {hover >= 0 && (
          <div className="marker" style={{ left: (hover / n) * 100 + "%" }}>
            {pts.map(
              (p, k) =>
                hidden !== k && (
                  <i
                    key={k}
                    style={{
                      top: (p[hover][1] / h) * 100 + "%",
                      background: cols[k],
                    }}
                  />
                ),
            )}
            <div className={"pop " + (hover > n * 0.6 ? "left" : "")}>
              <b>{labels[hover]}</b>
              {titles.map((v, k) => (
                <div key={k}>
                  {v} <strong>{data[k][hover]}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
export function Dashboard({ data, open, go, period }) {
  const list = data.list;
  const count = period === 7 ? 7 : 15,
    interval = period / count;
  const dates = Array.from({ length: count }, (_, k) =>
    date(-Math.floor((count - 1 - k) * interval)),
  );
  const labels = dates.map((k) =>
    new Date(k + "T12:00:00").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    }),
  );
  function aggregate(days) {
    const start = date(1 - days - period),
      end = date(1 - days);
    const within = (d) => d && d.slice(0, 10) >= start && d.slice(0, 10) < end;
    const rows = list.filter((i) => within(i.created_at)),
      sent = list.filter((i) => within(i.sent_at));
    const won = sent.filter((i) => i.status === "ACCEPTED");
    const pipeline = rows.filter(
      (i) =>
        i.currency === data.config.currency &&
        i.qid &&
        !["LOST", "EXPIRED", "REJECTED", "ACCEPTED"].includes(actual(i)),
    );
    return [
      rows.length,
      sent.length,
      (won.length * 100) / (sent.length || 1),
      pipeline.reduce((a, i) => a + i.sell, 0),
    ];
  }
  const current = aggregate(0),
    prev = aggregate(period);
  const chart = Array.from({ length: 4 }, (_, m) =>
    dates.map((d, k) =>
      list
        .filter((i) => {
          const t = (m === 1 ? i.sent_at : i.created_at)?.slice(0, 10);
          return (
            t &&
            t > (dates[k - 1] || date(-period)) &&
            t <= d &&
            (m !== 2 || i.status === "ACCEPTED") &&
            (m !== 3 ||
              (i.currency === data.config.currency &&
                i.qid &&
                !["LOST", "REJECTED", "EXPIRED", "ACCEPTED"].includes(
                  actual(i),
                )))
          );
        })
        .reduce((sum, x) => sum + (m === 3 ? x.sell : 1), 0),
    ),
  );
  chart[2] = dates.map(
    (t, k) =>
      list.filter(
        (i) =>
          i.status === "ACCEPTED" &&
          i.sent_at?.slice(0, 10) > (dates[k - 1] || date(-period)) &&
          i.sent_at.slice(0, 10) <= t,
      ).length / (chart[1][k] || 1),
  );
  const metrics = [
    "Total inquiries",
    "Quotations sent",
    "Win rate",
    "Pipeline value",
  ];
  const icons = [Inbox, Send, TrendingUp, Wallet];
  const actions = [
    [
      ClipboardCheck,
      "Pending approvals",
      list.filter((i) => actual(i) === "PENDING_APPROVAL").length,
      "Approval center",
      "PENDING_APPROVAL",
      "orange",
    ],
    [
      Calculator,
      "Manual pricing",
      list.filter((i) => i.status === "MANUAL_PRICING_REQUIRED").length,
      "Inquiries",
      "MANUAL_PRICING_REQUIRED",
      "purple",
    ],
    [
      MailQuestion,
      "Missing information",
      list.filter((i) => i.status === "NEEDS_INFORMATION").length,
      "Inquiries",
      "NEEDS_INFORMATION",
      "blue",
    ],
    [
      Clock3,
      "Follow-ups due",
      data.tasks.filter((t) => t.status === "Pending").length,
      "Follow-ups",
      "Pending",
      "green",
    ],
  ];
  return (
    <>
      <div className="kpis">
        {metrics.map((m, k) => {
          const Icon = icons[k],
            delta = prev[k]
              ? Math.round((1000 * (current[k] - prev[k])) / prev[k]) / 10
              : 0;
          const Trend =
            delta > 0 ? ArrowUpRight : delta < 0 ? ArrowDownRight : ArrowRight;
          return (
            <section
              className="panel kpi"
              key={k}
              title={
                [
                  "Inquiries received",
                  "Quotations sent",
                  "Accepted as a share of sent quotations",
                  "Open quotations in " + data.config.currency,
                ][k] + " during the selected period"
              }
            >
              <div className="metric">
                <span
                  className={"tile " + ["blue", "purple", "green", "orange"][k]}
                >
                  <Icon size={18} />
                </span>
                {m}
              </div>
              <div className="stat">
                {k === 2
                  ? current[k].toFixed(1) + "%"
                  : k === 3
                    ? money(current[k], data.config.currency)
                    : current[k]}
                <Spark series={chart[k]} n={k} />
              </div>
              <div className="compare">
                {prev[k] ? (
                  <>
                    <b className={delta < 0 ? "down" : ""}>
                      <Trend size={14} />
                      {prev[k] ? Math.abs(delta) + "%" : "—"}
                    </b>
                    vs. prior {period} days
                  </>
                ) : (
                  <>
                    {k === 3
                      ? data.config.currency + " · Open quotations"
                      : "No prior activity"}
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="overview">
        <Chart labels={labels} data={chart.slice(0, 2)} />
        <section className="panel queue">
          <div className="panelhead">
            <h2>Needs attention</h2>
            <span className="count">
              {actions.reduce((s, x) => s + x[2], 0)}
            </span>
          </div>
          {actions.map(([Icon, label, total, dest, filter, color]) => (
            <button key={label} onClick={() => go(dest, filter)}>
              <span className={"tile " + color}>
                <Icon size={18} />
              </span>
              {label}
              <strong>{total}</strong>
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      </div>
      <section className="panel">
        <div className="panelhead">
          <h2>Recent quotations</h2>
          <button className="link" onClick={() => go("Quotations")}>
            View all <ArrowRight size={15} />
          </button>
        </div>
        <Quotes
          list={list.filter((i) => i.qid).slice(0, 6)}
          open={open}
          short
        />
      </section>
      <section className="panel analytics">
        <div className="panelhead">
          <h2>Pipeline breakdown</h2>
          <span className="muted">All time</span>
        </div>
        <div>
          {[
            [
              "New today",
              list.filter((i) => i.created_at.startsWith(date())).length,
            ],
            ["Approved", list.filter((i) => actual(i) === "APPROVED").length],
            [
              "Customer replies",
              data.emails.filter(
                (m) => m.direction === "in" && m.category !== "Inquiry",
              ).length,
            ],
            ["Won", list.filter((i) => i.status === "ACCEPTED").length],
            ["Lost", list.filter((i) => i.status === "LOST").length],
            ["Expired", list.filter((i) => actual(i) === "EXPIRED").length],
            [
              "Conversion",
              (
                (list.filter((i) => i.status === "ACCEPTED").length * 100) /
                (list.length || 1)
              ).toFixed(1) + "%",
            ],
          ].map(([label, v]) => (
            <button
              key={label}
              onClick={() =>
                go(
                  label === "Customer replies" ? "Inbox" : "Inquiries",
                  {
                    Approved: "APPROVED",
                    Won: "ACCEPTED",
                    Lost: "LOST",
                    Expired: "EXPIRED",
                    "New today": "Today",
                    "Customer replies": "Responses",
                  }[label] || "All",
                )
              }
            >
              {label}
              <b>{v}</b>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
