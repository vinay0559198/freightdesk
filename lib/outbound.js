import { z } from "zod";
import {
  allow,
  check,
  config,
  day,
  live,
  one,
  uid,
  unexpired,
} from "./core.js";
export function ownsMailbox(user) {
  return user.role === "Administrator" && user.email === process.env.MAIL_OWNER;
}
export const allowedAddress = (v) =>
  !/\.(example|invalid|test|localhost|local)$|@example\.(com|net|org)$/i.test(
    v,
  );
async function envelope(d, i, kind, body) {
  check(live() && !i.sandbox, "This email is not live.", 409);
  check(
    allowedAddress(i.email),
    "Reserved example addresses cannot receive real mail.",
  );
  check(
    ![
      "RECEIVED",
      "ACKNOWLEDGED",
      "SUBMITTING",
      "APPROVING",
      "SENDING",
      "DELIVERY_REVIEW",
    ].includes(i.status),
    "Wait for the current operation to finish.",
    409,
  );
  const cfg = await config(d);
  const msg = await one(
    d,
    "select id,subject,message_id,thread_id,sender from emails where inquiry_id=$1 and direction='in' order by created_at desc,id desc limit 1",
    [i.id],
  );
  if (msg)
    check(
      msg.sender.toLowerCase() === i.email.toLowerCase() &&
        /^[a-f0-9]+$/i.test(msg.message_id),
      "Review the recipient in the original thread.",
      409,
    );
  if (kind === "acknowledge")
    check(i.ack_draft && !i.sent_at, "Acknowledgment already handled.", 409);
  if (kind === "follow")
    check(
      i.status === "SENT" &&
        i.valid_until >= day() &&
        (await one(
          d,
          "select id from follow_ups where quotation_id=$1 and status='Pending'",
          [i.qid],
        )),
      "No pending follow-up.",
      409,
    );
  const isQuote = kind === "send";
  if (isQuote) {
    check(
      i.status === "APPROVED" &&
        i.approved_at &&
        i.approved_by &&
        !i.sent_at &&
        i.details.recipient === i.email,
      "The current version needs approval.",
      409,
    );
    unexpired(i);
    check(
      await one(d, "select id from documents where quotation_id=$1", [i.qid]),
      "No approved document.",
      409,
    );
    body =
      "Hi " +
      i.name +
      ",\n\nPlease find attached quotation QT-" +
      i.num +
      " (v" +
      i.version +
      "), valid through " +
      i.valid_until +
      ".\n\n" +
      cfg.company;
  }
  const subject = msg ? msg.subject : "Freight quotation QT-" + i.num;
  return {
    from: process.env.MAIL_FROM,
    to: i.email,
    subject,
    body: z.string().trim().min(1).max(6000).parse(body),
    replyId: msg?.message_id || null,
    thread: msg?.thread_id || "qt-" + i.num,
    attachment: isQuote ? i.qid : null,
    filename: isQuote ? "QT-" + i.num + "-v" + i.version + ".pdf" : null,
  };
}
export async function preview(d, u, i, b) {
  check(
    ownsMailbox(u),
    "Only the mailbox owner can authorize Gmail delivery.",
    403,
  );
  const kind = z.enum(["acknowledge", "send", "follow", "reply"]).parse(b.kind);
  allow(u, kind === "send" ? "send" : "reply");
  const m = await envelope(d, i, kind, b.body);
  await d.query(
    "delete from mail_previews where confirmed_at is null and created_at<now()-interval '1 day'",
  );
  const p = await one(
    d,
    "insert into mail_previews(employee_id,inquiry_id,quotation_id,version,kind,envelope) values($1,$2,$3,$4,$5,$6) returning id",
    [u.id, i.id, i.qid, i.version, kind, m],
  );
  return {
    preview: p.id,
    from: m.from,
    to: m.to,
    subject: m.subject,
    body: m.body,
    attachment: m.attachment,
    filename: m.filename,
  };
}
export async function confirm(d, u, i, b) {
  check(ownsMailbox(u), "Only the mailbox owner can send through Gmail.", 403);
  check(
    b.confirm === true && b.preview,
    "Review and confirm this email first.",
    409,
  );
  const p = await one(
    d,
    `select * from mail_previews where id=$1 and employee_id=$2 and inquiry_id=$3 and kind=$4 and version=$5 and quotation_id is not distinct from $6::uuid and confirmed_at is null and created_at>now()-interval '10 minutes' for update`,
    [uid.parse(b.preview), u.id, i.id, b.action, i.version, i.qid],
  );
  check(
    p,
    "Confirmation has expired or was already used. Review the email again.",
    409,
  );
  const m = await envelope(d, i, p.kind, p.envelope.body);
  check(
    Object.entries(m).every(([k, v]) => p.envelope[k] === v),
    "Email changed. Review the latest version.",
    409,
  );
  return { preview: p.id, body: m.body };
}
export async function bindConfirmation(d, p, j) {
  if (!p) return;
  check(
    await one(
      d,
      "update mail_previews set job_id=$2,confirmed_at=now() where id=$1 and confirmed_at is null returning id",
      [p.preview, j],
    ),
    "Already submitted.",
    409,
  );
}
export async function approvedMail(d, j, i) {
  const p = await one(
    d,
    `select m.*,u.email,u.role from mail_previews m join users u on m.employee_id=u.id and u.active where m.job_id=$1 and m.confirmed_at is not null and m.confirmed_at>now()-interval '10 minutes' and m.employee_id=$2 and m.inquiry_id=$3 and m.version=$4 and m.quotation_id is not distinct from $5::uuid`,
    [j.id, j.employee_id, i.id, i.version, i.qid],
  );
  check(
    p &&
      ownsMailbox(p) &&
      p.envelope.to === i.email &&
      p.envelope.from === process.env.MAIL_FROM &&
      live() &&
      !i.sandbox,
    "Missing or stale Gmail confirmation.",
    409,
  );
  check(
    p.kind === (j.data.acknowledge ? "acknowledge" : j.kind) &&
      p.envelope.attachment === (j.kind === "send" ? i.qid : null),
    "Confirmation does not match this action.",
    409,
  );
  return p.envelope;
}
