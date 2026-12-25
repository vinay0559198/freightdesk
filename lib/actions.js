import { z } from "zod";
import { parse } from "csv-parse/sync";
import { randomUUID } from "node:crypto";
import {
  activity,
  autoAck,
  allow,
  baseQuery,
  check,
  config,
  configSchema,
  current,
  customer,
  day,
  email,
  get,
  job,
  live,
  one,
  password,
  rateSchema,
  rateFor,
  roles,
  saveQuote,
  shipment,
  status,
  uid,
  unexpired,
  word,
} from "./core.js";
import { ownsMailbox, preview, confirm, bindConfirmation } from "./outbound.js";
import { incoming } from "./engine.js";
import { follow } from "./ai.js";
import { modelStatus } from "./model.js";
export async function state(d, user) {
  const rows = async (s) => (await d.query(s)).rows;
  const [model, online] = await Promise.all([
    modelStatus(),
    fetch(new URL("/healthz", process.env.N8N_URL), {
      signal: AbortSignal.timeout(900),
      cache: "no-store",
    })
      .then((r) => r.ok)
      .catch(() => false),
  ]);
  return {
    user,
    online,
    config: await config(d),
    live: live(),
    autoAck: autoAck(),
    mailbox: process.env.MAIL_FROM,
    canDeliver: ownsMailbox(user),
    model,
    ai: model.type !== "rules" && model.ready,
    list: await rows(baseQuery + " order by i.updated_at desc"),
    rates: await rows(
      live()
        ? "select * from freight_rates where not sample order by created_at desc"
        : "select * from freight_rates order by created_at desc",
    ),
    users: await rows(
      "select id,name,email,role,active,created_at from users " +
        (live()
          ? "where password is not null or email not like '%@freightdesk.example' "
          : "") +
        "order by created_at",
    ),
    emails: await rows(
      "select e.id,e.inquiry_id,e.direction,e.sender,e.recipient,e.category,e.subject,e.created_at,e.result,c.company,coalesce(i.sandbox,e.message_id !~ '^[0-9a-f]+$') as sandbox from emails e join customers c on c.id=e.customer_id left join inquiries i on i.id=e.inquiry_id order by e.created_at desc",
    ),
    tasks: await rows(
      "select f.*,q.inquiry_id from follow_ups f join quotations q on q.id=f.quotation_id where f.status in ('Pending','Scheduled','Sending') and q.valid_until>=current_date order by due",
    ),
    jobs: await rows(
      "select id,kind,status,inquiry_id,execution,updated_at from jobs where status<>'Done' order by created_at desc limit 30",
    ),
    logs: await rows(
      "select event,execution,detail,created_at from workflow_logs order by created_at desc limit 20",
    ),
  };
}
export async function detail(d, id) {
  const rows = async (s) => (await d.query(s, [uid.parse(id)])).rows;
  return {
    history: await rows(
      "select a.*,u.name from activities a left join users u on a.employee_id=u.id where inquiry_id=$1 order by a.created_at desc,a.ctid desc",
    ),
    emails: await rows(
      "select * from emails where inquiry_id=$1 order by created_at",
    ),
    docs: await rows(
      "select d.id,d.filename,d.email_id,d.quotation_id from documents d left join emails e on e.id=d.email_id left join quotations q on q.id=d.quotation_id where e.inquiry_id=$1 or q.inquiry_id=$1",
    ),
    versions: await rows(
      "select q.id,q.version,q.status,q.created_at,q.sell,q.currency from quotations q where q.inquiry_id=$1 order by version desc",
    ),
    logs: await rows(
      "select execution,event,created_at,detail from workflow_logs where inquiry_id=$1 order by created_at desc",
    ),
  };
}
export async function action(d, u, b) {
  const a = b.action;
  if (a === "config") {
    allow(u, "admin");
    await d.query("update settings set data=$1", [configSchema.parse(b)]);
    await activity(d, null, "Settings updated", u.id);
    return {};
  }
  if (a === "retry") {
    allow(u, "admin");
    return { job: uid.parse(b.job) };
  }
  if (a === "password") {
    const p = z.string().min(12).max(128).parse(b.password);
    await d.query("update users set password=$1 where id=$2", [
      await password(p),
      u.id,
    ]);
    await d.query("delete from sessions where user_id=$1", [u.id]);
    await activity(d, null, "Password updated", u.id);
    return {};
  }
  if (a === "employee") {
    allow(u, "admin");
    check(b.userId !== u.id, "Use your profile to change your own password.");
    const p = b.password
      ? await password(z.string().min(12).max(128).parse(b.password))
      : null;
    const role = z.enum(roles).parse(b.role);
    if (b.userId) {
      await d.query(
        "update users set role=$1,active=$2,password=coalesce($3,password) where id=$4",
        [role, z.boolean().parse(b.active), p, uid.parse(b.userId)],
      );
      await d.query("delete from sessions where user_id=$1", [b.userId]);
    } else {
      check(p, "A password is required.");
      await d.query(
        "insert into users(name,email,role,password) values($1,$2,$3,$4)",
        [word.parse(b.name), email.parse(b.email), role, p],
      );
    }
    await activity(d, null, "Employee access updated", u.id, null, role);
    return {};
  }
  if (a === "rate" || a === "csv") {
    allow(u, "rate");
    const items =
      a === "rate"
        ? [b]
        : parse(z.string().max(500000).parse(b.csv), {
            columns: true,
            skip_empty_lines: true,
            trim: true,
            bom: true,
          });
    check(items.length && items.length <= 1000, "Provide 1–1000 rates.");
    for (const row of items) {
      const r = rateSchema.parse(row);
      check(r.starts <= r.expires, "Invalid rate validity.");
      await d.query(
        "insert into freight_rates(origin,destination,mode,equipment,source,currency,base,extra,starts,expires,transit) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        [
          r.origin,
          r.destination,
          r.mode,
          r.equipment,
          r.source,
          r.currency,
          r.base,
          r.extra,
          r.starts,
          r.expires,
          r.transit,
        ],
      );
    }
    await activity(d, null, "Imported " + items.length + " rates", u.id);
    return {};
  }
  if (a === "approveRate") {
    allow(u, "rateApprove");
    const r = await one(
      d,
      "update freight_rates set approved_by=$1 where id=$2 and expires>=current_date and approved_by is null returning *",
      [u.id, uid.parse(b.rate)],
    );
    check(r, "Expired or already approved.");
    await activity(d, null, "Approved freight rate", u.id, null, r.source);
    return {};
  }
  if (a === "intake" || a === "simulate") {
    allow(u, "intake");
    check(!live(), "Sandbox is off.");
    let data = b;
    if (a === "simulate") {
      const i = await get(d, b.id);
      current(i, b);
      const msg = await one(
        d,
        "select * from emails where inquiry_id=$1 order by created_at limit 1",
        [i.id],
      );
      check(msg, "No conversation yet.");
      data = {
        email: i.email,
        company: i.company,
        name: i.name,
        threadId: msg.thread_id,
        subject: "Re: " + msg.subject,
        body: b.body,
      };
    }
    const j = await job(
      d,
      "intake",
      u.id,
      undefined,
      incoming.parse({
        ...data,
        replyTo: undefined,
        received: undefined,
        attachments: [],
        messageId: b.messageId || randomUUID(),
        threadId: a === "simulate" ? data.threadId : randomUUID(),
      }),
    );
    return { job: j.id };
  }
  const chosenRate = async (s) => {
    if (!b.rateId) return;
    const r = await rateFor(d, s);
    check(
      r && r.id === b.rateId && r.currency === b.currency,
      "Rate changed. Select the rate again.",
    );
    return r;
  };
  if (a === "create") {
    allow(u, "prepare");
    const c = await customer(d, b),
      s = shipment({ ...b, missing: [], warnings: [] });
    const i = await one(
      d,
      "insert into inquiries(customer_id,shipment,owner_id,status,sandbox) values($1,$2,$3,$4,$5) returning *",
      [
        c.id,
        s,
        u.id,
        s.missing.length ? "NEEDS_INFORMATION" : "MANUAL_PRICING_REQUIRED",
        !live(),
      ],
    );
    await activity(d, i.id, "Inquiry created", u.id);
    if (b.lines?.length) await saveQuote(d, i, u.id, b, await chosenRate(s));
    return { id: i.id };
  }
  const i = await get(d, b.id);
  current(i, b);
  const q = i.qid;
  if (a === "previewMail") return preview(d, u, i, b);
  const approval =
    !i.sandbox && ["reply", "follow", "send", "acknowledge"].includes(a)
      ? await confirm(d, u, i, b)
      : undefined;
  if (a === "assign") {
    allow(u, "approve");
    check(
      await one(d, "select id from users where id=$1 and active", [
        uid.parse(b.owner),
      ]),
    );
    await d.query("update inquiries set owner_id=$2 where id=$1", [
      i.id,
      b.owner,
    ]);
    await d.query("update follow_ups set owner_id=$2 where quotation_id=$1", [
      q,
      b.owner,
    ]);
    await activity(d, i.id, "Assigned employee", u.id, q, b.owner);
    return {};
  }
  if (a === "reply" || a === "follow" || a === "acknowledge") {
    allow(u, "reply");
    check(!["RECEIVED", "ACKNOWLEDGED", "SENDING"].includes(i.status));
    if (a === "follow") {
      check(i.status === "SENT" && i.valid_until >= day());
      check(
        await one(
          d,
          "update follow_ups set status='Sending' where quotation_id=$1 and status='Pending' returning id",
          [q],
        ),
        "Task already processed",
      );
    }
    if (a === "acknowledge")
      check(approval && i.ack_draft, "Acknowledgment is unavailable", 409);
    const j = await job(d, a === "acknowledge" ? "reply" : a, u.id, i, {
      body: approval?.body ?? z.string().trim().min(1).max(6000).parse(b.body),
      acknowledge: a === "acknowledge",
    });
    await bindConfirmation(d, approval, j.id);
    if (a === "acknowledge")
      await d.query("update inquiries set ack_draft=null where id=$1", [i.id]);
    await activity(d, i.id, "Requested " + a, u.id, q);
    return { job: j.id };
  }
  if (a === "draftFollow") {
    allow(u, "reply");
    check(i.status === "SENT" && i.valid_until >= day());
    const draft = await follow(i);
    check(
      await one(
        d,
        "update follow_ups set status='Pending',draft=$2 where quotation_id=$1 and status='Scheduled' returning id",
        [q, draft.body],
      ),
    );
    await activity(d, i.id, "Follow-up drafted early", u.id, q, draft.source);
    return {};
  }
  if (a === "resolve") {
    allow(u, "approve");
    check(i.status === "RESPONSE_REVIEW_REQUIRED");
    const choice = z
      .enum([
        "ACCEPTED",
        "NEGOTIATION",
        "LOST",
        "CLARIFICATION_REQUESTED",
        "MANUAL_PRICING_REQUIRED",
      ])
      .parse(b.choice);
    check(
      i.sent_at
        ? choice !== "MANUAL_PRICING_REQUIRED"
        : choice === "MANUAL_PRICING_REQUIRED",
    );
    await status(d, i.id, choice, q);
    await activity(d, i.id, "Response reviewed", u.id, q, choice);
    return {};
  }
  if (a === "submit") {
    allow(u, "prepare");
    check(q && i.status === "QUOTATION_DRAFT", "Draft required", 409);
    unexpired(i);
    await status(d, i.id, "SUBMITTING", q);
    const j = await job(d, a, u.id, i);
    await activity(d, i.id, "Approval requested", u.id, q);
    return { job: j.id };
  }
  const cfg = await config(d);
  const checkpoint = async (kind, stage) => {
    const j = await job(d, kind, u.id, i);
    if (kind === "send") await bindConfirmation(d, approval, j.id);
    check(
      await one(
        d,
        "update gates set job_id=$3 where quotation_id=$1 and stage=$2 and job_id is null returning execution",
        [q, stage, j.id],
      ),
      "No active checkpoint. Refresh the quotation.",
      409,
    );
    return j.id;
  };
  if (["send", "approve", "revision", "reject"].includes(a)) {
    const send = a === "send";
    allow(u, send ? "send" : "approve");
    check(
      q && i.status === (send ? "APPROVED" : "PENDING_APPROVAL"),
      "Invalid quotation state.",
      409,
    );
    if (send || a === "approve") unexpired(i);
    if (a === "approve" && i.sell >= cfg.threshold && cfg.threshold > 0)
      check(
        ["Administrator", "Operations Manager"].includes(u.role),
        "Manager approval is required.",
      );
    if (send)
      check(i.approved_by && i.approved_at && !i.sent_at, "Approval missing.");
    const reason = ["revision", "reject"].includes(a)
      ? word.parse(b.reason)
      : "";
    await d.query(
      "insert into approvals(quotation_id,employee_id,action,reason) values($1,$2,$3,$4)",
      [q, u.id, a, reason],
    );
    const states = {
      send: "SENDING",
      approve: "APPROVING",
      revision: "REVISION_REQUESTED",
      reject: "REJECTED",
    };
    await status(d, i.id, states[a], q);
    const titles = {
      send: "Send requested",
      approve: "Approval recorded",
      revision: "Revision requested",
      reject: "Quotation rejected",
    };
    await activity(d, i.id, titles[a], u.id, q, reason);
    return { job: await checkpoint(a, send ? "send" : "review") };
  }
  check(["edit", "shipment"].includes(a));
  allow(u, "prepare");
  check(
    [
      "QUOTATION_DRAFT",
      "PENDING_APPROVAL",
      "REVISION_REQUESTED",
      "NEEDS_INFORMATION",
      "MANUAL_PRICING_REQUIRED",
      "APPROVED",
      "NEGOTIATION",
      "CLARIFICATION_REQUESTED",
      "REJECTED",
      "SENT",
      "RESPONSE_REVIEW_REQUIRED",
    ].includes(i.status),
    "Cannot edit in this state.",
  );
  const s = shipment({ ...b, missing: [], warnings: [] });
  check(!q || a === "edit", "Edit the quotation and its shipment together.");
  await d.query("update inquiries set shipment=$2,draft=null where id=$1", [
    i.id,
    s,
  ]);
  i.shipment = s;
  await activity(d, i.id, "Shipment details updated", u.id, q);
  if (a === "shipment") {
    await status(
      d,
      i.id,
      s.missing.length ? "NEEDS_INFORMATION" : "MANUAL_PRICING_REQUIRED",
    );
    return {};
  }
  let old;
  if (q) {
    if (["PENDING_APPROVAL", "APPROVED"].includes(i.status))
      old = await checkpoint(
        "edit",
        i.status === "APPROVED" ? "send" : "review",
      );
    if (!old) {
      const g = await one(
        d,
        "select stage from gates where quotation_id=$1 and job_id is null",
        [q],
      );
      if (g) old = await checkpoint("edit", g.stage);
    }
    if (!i.sent_at)
      await d.query("update quotations set status='SUPERSEDED' where id=$1", [
        q,
      ]);
    await d.query(
      "update follow_ups set status='Closed' where quotation_id=$1 and status<>'Sent'",
      [q],
    );
    await activity(
      d,
      i.id,
      "New version requested · previous authorization closed",
      u.id,
      q,
    );
  }
  await saveQuote(d, i, u.id, b, await chosenRate(s));
  return { job: old };
}
