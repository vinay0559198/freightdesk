import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
process.loadEnvFile();
process.env.MAIL_MODE = "confirm";
process.env.AUTO_ACK = "true";
process.env.MAIL_OWNER ||= "admin@freightdesk.local";
process.env.OPENAI_API_KEY = "";
process.env.AI_PROVIDER = "rules";
global.fetch = async () => {
  throw Error("No external requests in this test");
};
const { pool, one, get, day, rateFor } = await import("../lib/core.js");
const { action } = await import("../lib/actions.js");
const { run, suitableForAck } = await import("../lib/engine.js");
const d = await pool.connect();
const id = () => randomBytes(8).toString("hex");
try {
  await d.query("begin");
  const u = await one(
    d,
    "select id,email,role from users where email=$1 and active",
    [process.env.MAIL_OWNER],
  );
  assert.ok(u);
  const m = {
    messageId: id(),
    threadId: id(),
    directRequest: true,
    email: "client-" + id() + "@test.example.org",
    name: "Local test",
    subject: "Freight quotation request",
    body: "Please send a freight quote.\nOrigin: Shanghai\nDestination: Rotterdam\nMode: Ocean\nEquipment: 40HC\nQuantity: 1\nCargo: Tools",
    received: new Date().toISOString(),
    deliveredTo: process.env.MAIL_FROM,
  };
  assert.ok(suitableForAck(m));
  for (const patch of [
    { subject: "Re: Freight quotation request" },
    { email: "no-reply@test.example.org" },
    { directRequest: false },
    { body: "You can unsubscribe" },
    { replyTo: "someone@another.example" },
    { received: "2021-01-01" },
    { email: process.env.MAIL_FROM },
  ])
    assert.ok(!suitableForAck({ ...m, ...patch }));
  const op = async (name, input, execution = "123") =>
    run(d, name, {
      input,
      execution,
      resume: "http://localhost:5678/webhook-waiting/" + execution,
    });
  assert.ok(
    (await op("receive", { ...m, subject: "Lunch", body: "Hi" })).ignored,
  );
  const ref = await op("receive", m);
  assert.equal((await op("classify", ref)).route, "new");
  const ack = await op("ack", ref);
  assert.ok(
    !ack.local &&
      !ack.pdf &&
      ack.to === m.email &&
      ack.replyId === m.messageId &&
      ack.body.includes("Thank you"),
  );
  await assert.rejects(op("ack", ref));
  assert.ok(
    (await op("record", { ...ref, id: id(), threadId: m.threadId })).extract,
  );
  const { shipment } = await op("extract", ref);
  assert.equal(shipment.missing.length, 0);
  const r = await rateFor(d, shipment);
  assert.ok(!r?.sample);
  if (!r) assert.equal((await op("rate", ref)).rate, null);
  assert.equal(
    (await op("classify", await op("receive", m))).route,
    "duplicate",
  );
  const { inquiry_id } = await one(
    d,
    "select inquiry_id from jobs where id=$1",
    [ref.job],
  );
  const data = await get(d, inquiry_id);
  assert.equal(data.sandbox, false);
  if (!r) assert.equal(data.status, "MANUAL_PRICING_REQUIRED");
  else
    await d.query(
      "update inquiries set status='MANUAL_PRICING_REQUIRED' where id=$1",
      [inquiry_id],
    );
  const act = (actionName, params = {}, user = u) =>
    action(d, user, {
      id: inquiry_id,
      qid: null,
      version: 0,
      action: actionName,
      ...params,
    });
  await assert.rejects(act("reply", { body: "test" }), { status: 409 });
  await assert.rejects(
    act(
      "previewMail",
      { kind: "reply", body: "test" },
      { ...u, role: "Sales Employee" },
    ),
    { status: 403 },
  );
  const preview = await act("previewMail", {
    kind: "reply",
    body: "Reviewed text",
  });
  const click = { confirm: true, preview: preview.preview, body: "altered" };
  await assert.rejects(act("follow", click), { status: 409 });
  const reply = await act("reply", click);
  await assert.rejects(act("reply", click), { status: 409 });
  assert.equal((await op("dispatch", reply, "124")).body, "Reviewed text");
  await op("record", { ...reply, id: id(), threadId: m.threadId }, "124");
  await act("edit", {
    ...shipment,
    lines: [{ label: "Freight", cost: 100, sell: 120 }],
    valid_until: day(7),
    currency: "USD",
  });
  const { qid, version } = await get(d, inquiry_id);
  const v = { qid, version };
  const submit = await act("submit", v);
  await op("gateReview", submit, "125");
  await assert.rejects(act("previewMail", { ...v, kind: "send" }), {
    status: 409,
  });
  const approve = await act("approve", v);
  assert.equal((await op("decision", approve, "125")).approved, true);
  await op("gateSend", approve, "125");
  await assert.rejects(act("send", v), { status: 409 });
  const review = await act("previewMail", { ...v, kind: "send" });
  assert.equal(review.attachment, qid);
  const send = await act("send", {
    ...v,
    confirm: true,
    preview: review.preview,
  });
  const pdf = await op("dispatch", send, "125");
  assert.ok(
    pdf.pdf &&
      Buffer.from(pdf.pdf, "base64").subarray(0, 4).toString() === "%PDF",
  );
  assert.equal(pdf.to, m.email);
  assert.equal(pdf.replyId, m.messageId);
  await assert.rejects(op("dispatch", send, "125"));
  await op("record", { ...send, id: id(), threadId: m.threadId }, "125");
  const response = await op("receive", {
    ...m,
    messageId: id(),
    body: "Thanks",
    subject: "Re: Freight quotation request",
  });
  assert.equal((await op("classify", response)).route, "reply");
  await assert.rejects(op("ack", response));
  assert.equal(
    (
      await one(
        d,
        "select count(*)::int as n from emails where inquiry_id=$1 and category='Acknowledgment'",
        [inquiry_id],
      )
    ).n,
    1,
  );
  console.log(
    "PASS · One thank-you, duplicate and reply protection, extraction, pricing, PDF, approval, owner confirmation and replay checks. No email delivered.",
  );
} finally {
  await d.query("rollback");
  d.release();
  await pool.end();
}
