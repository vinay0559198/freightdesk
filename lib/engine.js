import { z } from "zod";
import {
  activity,
  autoAck,
  check,
  config,
  customer,
  day,
  email,
  get,
  job,
  live,
  one,
  pool,
  rateFor,
  rateLines,
  saveQuote,
  status,
  tx,
  uid,
  unexpired,
  word,
} from "./core.js";
import { allowedAddress, approvedMail } from "./outbound.js";
import { classify, extract, follow } from "./ai.js";
export const incoming = z.object({
  messageId: word,
  threadId: word,
  email,
  name: word,
  company: word.optional(),
  replyTo: email.optional(),
  subject: word,
  body: z.string().max(100000),
  received: z.string().optional(),
  directRequest: z.boolean().default(false),
  deliveredTo: z.string().optional(),
  attachments: z
    .array(z.object({ name: word, base64: z.string().max(8100000) }))
    .max(30)
    .default([]),
});
const log = async (d, j, e, event) =>
  d.query(
    "insert into workflow_logs(job_id,inquiry_id,execution,event) values($1,$2,$3,$4)",
    [j.id, j.inquiry_id, e, event],
  );
async function finish(d, j, state = "Done") {
  await d.query("update jobs set status=$2,updated_at=now() where id=$1", [
    j.id,
    state,
  ]);
}
async function mail(d, j, e) {
  const m = incoming.parse(j.data);
  check(j.status === "Queued" && j.kind === "intake", "Already processed", 409);
  await d.query("select pg_advisory_xact_lock(hashtext($1))", [m.messageId]);
  if (
    await one(d, "select id from emails where message_id=$1", [m.messageId])
  ) {
    await finish(d, j);
    return { route: "duplicate" };
  }
  await d.query("select pg_advisory_xact_lock(1,hashtext($1))", [m.threadId]);
  const c = await customer(d, m),
    existing = await one(
      d,
      "select inquiry_id from emails where thread_id=$1 and customer_id=$2 and inquiry_id is not null limit 1",
      [m.threadId, c.id],
    );
  const reply = !!existing,
    result = await classify(
      reply ? m.body : m.subject + "\n" + m.body,
      reply,
    ).catch(async () => {
      await log(d, j, e, "AI classification failed · review required");
      return {
        category: "Review",
        summary: "Classification unavailable. Read original message.",
        source: "Employee review",
        certain: false,
      };
    });
  let i,
    route = "unrelated";
  const owner = await one(
    d,
    "select id from users where active and role='Administrator' order by created_at limit 1",
  );
  if (existing) i = await get(d, existing.inquiry_id);
  const good = result.certain && (!m.replyTo || m.replyTo === m.email);
  const autoEligible = good && !reply && !j.employee_id && suitableForAck(m);
  if (!i && result.category !== "Unrelated") {
    route = good && result.category === "Inquiry" ? "new" : "review";
    i = await one(
      d,
      "insert into inquiries(customer_id,owner_id,shipment,status,summary,sandbox) values($1,$2,$3,$4,$5,$6) returning *",
      [
        c.id,
        owner.id,
        { missing: ["Shipment details"] },
        route === "new" ? "RECEIVED" : "RESPONSE_REVIEW_REQUIRED",
        result.summary,
        Boolean(j.employee_id),
      ],
    );
    await activity(d, i.id, "Inquiry received", null, null, m.subject, e);
  } else if (i) {
    route = "reply";
    const states = {
      Acceptance: "ACCEPTED",
      Negotiation: "NEGOTIATION",
      Rejection: "LOST",
      Clarification: "CLARIFICATION_REQUESTED",
    };
    let state =
      good &&
      i.sent_at &&
      i.valid_until >= day() &&
      [
        "SENT",
        "NEGOTIATION",
        "CLARIFICATION_REQUESTED",
        "RESPONSE_REVIEW_REQUIRED",
      ].includes(i.status)
        ? states[result.category]
        : "";
    state = state || "RESPONSE_REVIEW_REQUIRED";
    if (
      ![
        "ACCEPTED",
        "LOST",
        "REJECTED",
        "SENDING",
        "APPROVING",
        "SUBMITTING",
      ].includes(i.status)
    ) {
      if (!i.sent_at && ["PENDING_APPROVAL", "APPROVED"].includes(i.status))
        await d.query(
          "update quotations set approved_at=null,approved_by=null where id=$1",
          [i.qid],
        );
      await status(d, i.id, state, i.qid);
      await d.query(
        "update follow_ups set status='Closed' where quotation_id=$1 and status<>'Sent'",
        [i.qid],
      );
    }
    await activity(
      d,
      i.id,
      "Customer response · " + result.category,
      null,
      i.qid,
      result.summary,
      e,
    );
  }
  const msg = await one(
    d,
    `insert into emails(message_id,thread_id,customer_id,inquiry_id,quotation_id,direction,sender,recipient,subject,body,category,summary,result,created_at) values($1,$2,$3,$4,$5,'in',$6,$7,$8,$9,$10,$11,'Received',coalesce($12,now())) returning id`,
    [
      m.messageId,
      m.threadId,
      c.id,
      i?.id,
      i?.qid,
      m.email,
      process.env.MAIL_FROM,
      m.subject,
      m.body,
      result.category,
      result.summary,
      m.received,
    ],
  );
  for (const a of m.attachments)
    await d.query(
      "insert into documents(email_id,filename,data) values($1,$2,$3)",
      [msg.id, a.name, Buffer.from(a.base64, "base64")],
    );
  await d.query(
    "update jobs set inquiry_id=$2, data=$3,status=$4,updated_at=now() where id=$1",
    [
      j.id,
      i?.id,
      {
        message: msg.id,
        replySafe: good,
        autoEligible,
        classification: result.source,
      },
      route === "new" ? "Classified" : "Done",
    ],
  );
  await log(
    d,
    { ...j, inquiry_id: i?.id },
    e,
    "Classification · " + result.source,
  );
  return { route, job: j.id };
}
const freightTerms =
  /\b(freight|shipping|shipment|cargo|container|fcl|lcl|ocean|logistics|airfreight|sea ?freight|transport(?:ation)?)\b/i;
const quoteTerms =
  /\b(quot(?:e|es|ation|ations)|rates?|rfq|pricing|prices?|estimate|costs?|enquiry|inquiry)\b/i;
function looksLikeRequest(m) {
  const text = m.subject + "\n" + m.body.slice(0, 5000);
  return freightTerms.test(text) && quoteTerms.test(text);
}
export function suitableForAck(m) {
  const received = Date.parse(m.received || "");
  const age = Date.now() - received;
  return (
    m.directRequest === true &&
    !!process.env.MAIL_FROM &&
    m.deliveredTo === process.env.MAIL_FROM &&
    looksLikeRequest(m) &&
    allowedAddress(m.email) &&
    m.email !== process.env.MAIL_FROM &&
    (!m.replyTo || m.replyTo === m.email) &&
    !/^(?:no[._-]?reply|do[._-]?not[._-]?reply|mailer-daemon|postmaster|bounce|notifications?)(?:[+._-]|@)/i.test(
      m.email,
    ) &&
    !/^\s*(?:re|fw|fwd|automatic reply|auto(?:matic)? response|out of office)\s*:/i.test(
      m.subject,
    ) &&
    !/\b(?:unsubscribe|newsletter|undeliverable|delivery failure|delivery status notification|out of office|automatic reply|auto[- ]?generated)\b/i.test(
      m.subject + "\n" + m.body,
    ) &&
    /^[a-f\d]{10,30}$/i.test(m.messageId) &&
    /^[a-f\d]{10,30}$/i.test(m.threadId) &&
    Number.isFinite(age) &&
    age >= -10 * 60000 &&
    age < 86400000
  );
}
function resumeURL(raw) {
  const url = new URL(raw);
  check(
    /^\/webhook-waiting\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname),
    "Unexpected wait path",
  );
  return new URL(url.pathname + url.search, process.env.N8N_URL).href;
}
export async function run(d, op, { input: v, execution, resume }) {
  const e = String(execution);
  if (op === "receive") {
    check(live(), "Live intake is disabled");
    const m = incoming.parse(v);
    const ignored = {
      job: "00000000-0000-0000-0000-000000000000",
      ignored: true,
    };
    if (
      m.email === process.env.MAIL_FROM ||
      !/^[a-f\d]{10,30}$/i.test(m.messageId) ||
      !/^[a-f\d]{10,30}$/i.test(m.threadId)
    )
      return ignored;
    if (
      !looksLikeRequest(m) &&
      !(await one(d, "select id from emails where thread_id=$1 limit 1", [
        m.threadId,
      ]))
    )
      return ignored;
    const r = await job(d, "intake", undefined, undefined, m);
    return { job: r.id };
  }
  if (op === "draft") {
    const f = await one(
      d,
      "select f.*,q.inquiry_id from follow_ups f join quotations q on q.id=f.quotation_id where f.id=$1 and f.id in (select id from due_tasks) for update of f",
      [uid.parse(v.id)],
    );
    if (!f) return { skipped: true };
    const i = await get(d, f.inquiry_id);
    check(i.status === "SENT" && i.qid === f.quotation_id);
    const draft = await follow(i);
    await d.query(
      "update follow_ups set draft=$2,status='Pending' where id=$1",
      [f.id, draft.body],
    );
    await activity(d, i.id, "Follow-up drafted", null, i.qid, draft.source, e);
    await d.query(
      "insert into workflow_logs(inquiry_id,execution,event) values($1,$2,'Follow-up drafted')",
      [i.id, e],
    );
    return { ready: true };
  }
  const j = await one(d, "select * from jobs where id=$1 for update", [
    uid.parse(v.job),
  ]);
  check(j, "Unknown job", 404);
  check(!j.execution || j.execution === e, "Job has already started", 409);
  await d.query("update jobs set execution=$2,updated_at=now() where id=$1", [
    j.id,
    e,
  ]);
  if (op === "classify") {
    const r = await mail(d, j, e);
    j.inquiry_id = (
      await one(d, "select inquiry_id from jobs where id=$1", [j.id])
    ).inquiry_id;
    await log(d, j, e, op);
    return r;
  }
  await log(d, j, e, op);
  const i = await get(d, j.inquiry_id),
    cfg = await config(d),
    id = j.id,
    q = i.qid;
  const event = (title, detail) =>
    activity(d, i.id, title, j.employee_id, q, detail, e);
  const same = () =>
    check(j.quotation_id === q, "Quotation version changed", 409);
  if (op === "extract") {
    check(
      j.kind === "intake" && ["Acknowledged", "AckDrafted"].includes(j.status),
    );
    const m = await one(d, "select subject,body from emails where id=$1", [
      j.data.message,
    ]);
    const s = await extract(m.subject + "\n" + m.body).catch(async () => {
      await log(d, j, e, "Extraction failed · employee review");
      return {
        missing: ["shipment details"],
        extractedBy: "Employee review",
        warnings: [
          "Check the original email and enter shipment details manually.",
        ],
      };
    });
    await log(d, j, e, "Extraction · " + s.extractedBy);
    const draft = s.missing.length
      ? "Hi " +
        i.name +
        ",\n\nCould you please confirm the following shipment information? " +
        s.missing.join(", ") +
        ".\n\nThank you."
      : "";
    await d.query("update inquiries set shipment=$2,draft=$3 where id=$1", [
      i.id,
      s,
      draft,
    ]);
    const fromModel = /^(Ollama|OpenAI) · /.test(j.data.classification ?? "");
    if ("origin" in s && (!i.summary?.trim() || !fromModel))
      await d.query("update inquiries set summary=$2 where id=$1", [
        i.id,
        [
          s.mode,
          s.cargo,
          s.origin && s.destination ? s.origin + " to " + s.destination : "",
          s.quantity ? s.quantity + " unit(s)" : "",
          s.weight,
        ]
          .filter(Boolean)
          .join(" · ") || i.summary,
      ]);
    await event("Shipment details extracted", s.warnings.join(", "));
    if (s.missing.length) {
      await status(d, i.id, "NEEDS_INFORMATION");
      await event("Missing information", s.missing.join(", "));
      await finish(d, j);
    } else await finish(d, j, "Extracted");
    return { job: id, shipment: s };
  }
  if (op === "rate" || op === "price") {
    check(j.kind === "intake" && j.status === "Extracted" && !q);
    const r = await rateFor(d, i.shipment);
    if (!r) {
      await status(d, i.id, "MANUAL_PRICING_REQUIRED");
      await event("No matching approved rate");
      await finish(d, j);
      return { job: id, rate: null };
    }
    if (op === "rate")
      return { job: id, rate: r, shipment: i.shipment, markup: cfg.markup };
    const lines = rateLines(r, i.shipment.quantity, cfg.markup);
    check(
      r.id === v.rate &&
        ["cost", "sell"].every(
          (k) => Math.abs(lines.reduce((s, l) => s + l[k], 0) - v[k]) < 0.001,
        ),
      "Rate changed. Reprice this inquiry.",
    );
    await event("Pricing prepared", r.source);
    const quote = await saveQuote(
      d,
      i,
      i.owner_id,
      {
        lines,
        currency: r.currency,
        valid_until: [day(cfg.validity), r.expires].sort()[0],
      },
      r,
      e,
    );
    await d.query(
      "update jobs set quotation_id=$2,status='Priced' where id=$1",
      [id, quote.id],
    );
    return { job: id };
  }
  if (op === "gateReview" || op === "gateSend") {
    same();
    unexpired(i);
    const review = op === "gateReview";
    check(
      review
        ? ["Queued", "Priced"].includes(j.status) &&
            ["SUBMITTING", "QUOTATION_DRAFT"].includes(i.status)
        : j.status === "Reviewed" && i.status === "APPROVING",
    );
    await d.query(
      "insert into gates(quotation_id,stage,url,execution) values($1,$2,$3,$4)",
      [q, review ? "review" : "send", resumeURL(resume), e],
    );
    await status(d, i.id, review ? "PENDING_APPROVAL" : "APPROVED", q);
    await event(
      review ? "Submitted for approval" : "Approved · version " + i.version,
    );
    await finish(d, j);
    return { version: i.version };
  }
  if (
    op === "decision" ||
    (op === "dispatch" && ["send", "edit"].includes(j.kind))
  ) {
    const g = await one(
      d,
      "select stage from gates where job_id=$1 and execution=$2",
      [id, e],
    );
    check(
      g?.stage === (op === "decision" ? "review" : "send") &&
        j.status === "Queued",
      "Invalid checkpoint",
    );
    if (j.kind !== "approve" && j.kind !== "send") {
      await finish(d, j);
      return { approved: false, local: true, job: id };
    }
    same();
    unexpired(i);
    if (op === "decision") {
      check(j.kind === "approve" && i.status === "APPROVING");
      await d.query(
        "update quotations set approved_by=$2,approved_at=now() where id=$1",
        [q, j.employee_id],
      );
      await finish(d, j, "Reviewed");
      return { approved: true, job: id };
    }
  }
  if (op === "ack" || op === "dispatch") {
    same();
    check(
      op === "ack"
        ? j.kind === "intake" && j.status === "Classified"
        : ["reply", "follow", "send"].includes(j.kind) && j.status === "Queued",
    );
    const quote = j.kind === "send",
      ack = j.kind === "intake";
    const thankYou =
      ack &&
      !i.sandbox &&
      autoAck() &&
      j.data.autoEligible === true &&
      !j.employee_id &&
      i.status === "RECEIVED" &&
      !q;
    if (ack && !i.sandbox && !thankYou) {
      await d.query("update inquiries set ack_draft=$2 where id=$1", [
        i.id,
        cfg.ack,
      ]);
      await finish(d, j, "AckDrafted");
      await event(
        "Acknowledgment drafted",
        "Waiting for mailbox owner confirmation.",
      );
      return { job: id, local: true };
    }
    if (quote)
      check(
        i.status === "SENDING" &&
          i.approved_by &&
          !i.sent_at &&
          i.email === i.details.recipient,
        "No matching approval",
      );
    if (j.kind === "follow") {
      unexpired(i);
      check(i.status === "SENT");
    }
    const doc = quote
      ? await one(
          d,
          "select data,filename from documents where quotation_id=$1",
          [q],
        )
      : null;
    if (quote) check(doc, "PDF missing");
    const msg = await one(
      d,
      "select * from emails where inquiry_id=$1 and direction='in' order by created_at asc limit 1",
      [i.id],
    );
    const local = i.sandbox;
    if (thankYou) {
      check(
        msg &&
          msg.id === j.data.message &&
          msg.sender === i.email &&
          allowedAddress(i.email) &&
          msg.recipient === process.env.MAIL_FROM &&
          msg.category === "Inquiry" &&
          j.data.replySafe,
        "Check the sender and original Gmail message.",
        409,
      );
      check(
        !(await one(
          d,
          "select 1 from emails where inquiry_id=$1 and direction='out'",
          [i.id],
        )),
        "An acknowledgment has already been sent.",
        409,
      );
      await event("Automatic thank-you prepared", i.email);
    }
    const confirmed = local || thankYou ? null : await approvedMail(d, j, i);
    check(
      local || !i.email.endsWith(".example"),
      "Test address cannot receive mail.",
    );
    const outgoing = confirmed
      ? { ...confirmed, local: false }
      : {
          to: i.email,
          subject: msg
            ? (local ? "Re: " : "") + msg.subject
            : "Freight quotation QT-" + i.num,
          body: ack
            ? cfg.ack
            : quote
              ? "Hi " +
                i.name +
                ",\n\nPlease find attached quotation QT-" +
                i.num +
                " (v" +
                i.version +
                "), valid through " +
                i.valid_until +
                ".\n\n" +
                cfg.company
              : j.data.body,
          replyId: msg?.message_id,
          thread: msg?.thread_id || "qt-" + i.num,
          local,
        };
    await d.query(
      "update jobs set status='Delivering',data=data||$2::jsonb where id=$1",
      [id, { outgoing }],
    );
    return {
      ...outgoing,
      job: id,
      pdf: doc?.data.toString("base64"),
      filename: doc?.filename,
    };
  }
  if (op === "record" || op === "failure") {
    if (j.kind === "intake" && j.status === "AckDrafted" && !i.sandbox) {
      return { job: id, extract: true };
    }
    if (j.kind === "edit" && j.status === "Done") return { extract: false };
    check(j.status === "Delivering");
    const m = j.data.outgoing,
      ack = j.kind === "intake",
      quote = j.kind === "send";
    if (op === "failure" || (!m.local && !v.id)) {
      await event(
        "Delivery requires reconciliation",
        "Check Gmail before retrying.",
      );
      await finish(d, j, "Unconfirmed");
      if (quote) await status(d, i.id, "DELIVERY_REVIEW", q);
      if (ack) {
        await status(d, i.id, "RESPONSE_REVIEW_REQUIRED");
        await d.query("update inquiries set summary=$2 where id=$1", [
          i.id,
          "Thank-you delivery unconfirmed. Check Gmail before replying.",
        ]);
      }
      if (j.kind === "follow")
        await d.query(
          "update follow_ups set status='Unconfirmed' where quotation_id=$1",
          [q],
        );
      return { extract: false };
    }
    const title =
      ack || j.data.acknowledge
        ? "Acknowledgment"
        : quote
          ? "Quotation"
          : j.kind === "reply"
            ? "Reply"
            : "Follow-up";
    await d.query(
      `insert into emails(message_id,thread_id,customer_id,inquiry_id,quotation_id,direction,sender,recipient,subject,body,category,employee_id,result) values($1,$2,$3,$4,$5,'out',$6,$7,$8,$9,$10,$11,$12)`,
      [
        m.local ? "local-" + id : v.id,
        v.threadId || m.thread,
        i.customer_id,
        i.id,
        j.quotation_id,
        process.env.MAIL_FROM,
        m.to,
        m.subject,
        m.body,
        title,
        j.employee_id,
        m.local ? "Simulated" : "Sent",
      ],
    );
    await event(title + (m.local ? " sent · sandbox" : " sent"), m.to);
    if (ack && i.status !== "RECEIVED") {
      await finish(d, j);
      return { extract: false };
    }
    if (ack) await status(d, i.id, "ACKNOWLEDGED");
    if (!m.local)
      await d.query("update inquiries set ack_draft=null where id=$1", [i.id]);
    if (quote) {
      await status(d, i.id, "SENT", q);
      await d.query("update quotations set sent_at=now() where id=$1", [q]);
      await d.query(
        "insert into follow_ups(quotation_id,owner_id,due) values($1,$2,now()+$3*interval '1 day')",
        [q, i.owner_id, cfg.followDays],
      );
      await event("Follow-up scheduled", day(cfg.followDays));
    }
    if (j.kind === "follow")
      await d.query(
        "update follow_ups set status='Sent',draft=$2 where quotation_id=$1",
        [q, m.body],
      );
    await finish(d, j, ack ? "Acknowledged" : "Done");
    return { job: id, extract: ack };
  }
  throw Error("Unknown engine operation");
}
export async function engine(op, b) {
  try {
    const result = await tx((d) => run(d, op, b));
    // Every Gmail item needs its own execution because an n8n Wait pauses the whole run.
    // The authenticated portal trigger picks the job up. The parent queue query gets no match.
    if (op === "receive" && result.job && !("ignored" in result)) {
      await trigger(result.job);
      return { job: "00000000-0000-0000-0000-000000000000", forwarded: true };
    }
    return result;
  } catch (err) {
    const id = uid.safeParse(b.input?.job);
    await pool.query(
      `insert into workflow_logs(job_id,inquiry_id,execution,event,detail) select j.id,j.inquiry_id,$2,$3,$4 from (select 1) t left join jobs j on j.id=$1`,
      [
        id.success ? id.data : null,
        String(b.execution),
        "Error · " + op,
        err instanceof Error ? err.message.slice(0, 300) : "Failed",
      ],
    );
    throw err;
  }
}
export async function trigger(id) {
  const j = (
    await pool.query(
      "select j.id,j.kind,j.status,g.url from jobs j left join gates g on g.job_id=j.id where j.id=$1",
      [id],
    )
  ).rows[0];
  check(j && j.status === "Queued", "This job already started.");
  const url = j.url
    ? resumeURL(j.url)
    : new URL("/webhook/freightdesk-v1-jobs", process.env.N8N_URL);
  for (let n = 0; n < 4; n++) {
    try {
      const result = await fetch(url, {
        method: "POST",
        redirect: "error",
        headers: {
          "X-Freightdesk-Key": process.env.ENGINE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ job: id }),
        signal: AbortSignal.timeout(5500),
      });
      if (result.ok) return;
      if (result.status === 401 || result.status === 403) break;
    } catch {
      if (n === 3) break;
    }
    await new Promise((r) => setTimeout(r, 400 * (n + 1)));
  }
  await pool.query(
    "insert into workflow_logs(job_id,inquiry_id,event,detail) select id,inquiry_id,'Connection error','Check n8n and retry the queued job.' from jobs where id=$1",
    [id],
  );
  check(
    false,
    "n8n did not acknowledge the request. Retry the queued job in Settings.",
    503,
  );
}
