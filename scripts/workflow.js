import { randomUUID } from "node:crypto";
import fs from "node:fs";
const nodes = [],
  connections = {};
const key = {
  httpHeaderAuth: {
    id: "FreightDeskDemo3",
    name: "FreightDesk · Private bridge",
  },
};
const db = {
  postgres: { id: "FreightDeskDemo2", name: "FreightDesk · Queue reader" },
};
const base = process.env.N8N_APP_URL || "http://host.docker.internal:4321";
function node(name, type, typeVersion, x, y, parameters, extras = {}) {
  nodes.push({
    id: randomUUID(),
    name,
    type: "n8n-nodes-base." + type,
    typeVersion,
    position: [x, y],
    parameters,
    ...extras,
  });
  return name;
}
function link(a, b, i = 0) {
  let m = (connections[a] ??= { main: [] }).main;
  while (m.length <= i) m.push([]);
  m[i].push({ node: b, type: "main", index: 0 });
}
function chain(...a) {
  for (let i = 1; i < a.length; i++) link(a[i - 1], a[i]);
}
function http(name, op, x, y, value = "$json", extra = {}) {
  return node(
    name,
    "httpRequest",
    4.2,
    x,
    y,
    {
      method: "POST",
      url: base + "/api/engine/" + op,
      authentication: "genericCredentialType",
      genericAuthType: "httpHeaderAuth",
      sendBody: true,
      contentType: "json",
      specifyBody: "json",
      jsonBody:
        "={{ JSON.stringify({ input: " +
        value +
        ", execution: $execution.id, resume: " +
        (op.startsWith("gate") ? "$execution.resumeUrl" : "null") +
        " }) }}",
      options: { timeout: 100000 },
    },
    { credentials: key, ...extra },
  );
}
const code = (name, x, y, jsCode) => node(name, "code", 2, x, y, { jsCode });
const iff = (name, x, y, test) =>
  node(name, "if", 2.2, x, y, {
    conditions: {
      options: {
        caseSensitive: true,
        leftValue: "",
        typeValidation: "strict",
        version: 2,
      },
      conditions: [
        {
          id: randomUUID(),
          leftValue: "={{ Boolean(" + test + ") }}",
          rightValue: "",
          operator: { type: "boolean", operation: "true", singleValue: true },
        },
      ],
      combinator: "and",
    },
    options: {},
  });
function sql(name, x, y, query, repl) {
  return node(
    name,
    "postgres",
    2.6,
    x,
    y,
    {
      operation: "executeQuery",
      query,
      options: repl ? { queryReplacement: repl } : {},
    },
    { credentials: db, retryOnFail: true, maxTries: 3 },
  );
}
function wait(name, x, y) {
  return node(
    name,
    "wait",
    1.1,
    x,
    y,
    {
      resume: "webhook",
      httpMethod: "POST",
      incomingAuthentication: "headerAuth",
      responseMode: "onReceived",
      options: {},
    },
    { credentials: key, webhookId: randomUUID() },
  );
}
function note(name, x, y, width, height, color, content) {
  node(name, "stickyNote", 1, x, y, { content, width, height, color });
}
note(
  "Intake",
  -120,
  -440,
  1170,
  780,
  5,
  "## 01   /   Incoming requests\nCheck new freight requests once a minute. Skip self-mail and automated messages. The app submits a job ID only.",
);
note(
  "Classification",
  1090,
  -440,
  920,
  780,
  4,
  "## 02   /   Classification and routing\nDeduplicate messages, link threads and flag ambiguous replies.",
);
note(
  "Rates",
  -120,
  420,
  2130,
  440,
  6,
  "## 03   /   Shipment, rates and quotation\nSave missing fields for review. Use approved rate sheets only. Cost and selling price are checked again before saving.",
);
note(
  "Human controls",
  -120,
  940,
  2130,
  460,
  5,
  "## 04   /   Human authorization\nTwo authenticated pauses. An edit or rejection ends the current version. Each resubmission starts a new review.",
);
note(
  "Delivery",
  2130,
  -440,
  2010,
  1300,
  3,
  "## 05   /   Outbox and receipts\nOne thank-you per eligible new request. All other Gmail messages require confirmation. PDFs need an approved version.",
);
note(
  "Schedule",
  2130,
  940,
  1520,
  460,
  4,
  "## 06   /   Follow-ups\nOnly unanswered, unexpired quotes are eligible. Employees review the draft before delivery.",
);
const webhook = node(
  "Employee portal",
  "webhook",
  2.1,
  0,
  100,
  {
    httpMethod: "POST",
    path: "freightdesk-v1-jobs",
    authentication: "headerAuth",
    responseMode: "onReceived",
    options: {},
  },
  { credentials: key, webhookId: randomUUID() },
);
const gmail = node(
  "Quotation inbox",
  "gmailTrigger",
  1.3,
  0,
  -220,
  {
    pollTimes: { item: [{ mode: "everyMinute" }] },
    simple: false,
    filters: {
      q: 'in:inbox -from:me {subject:freight subject:"shipping quote" subject:"shipping quotation" subject:"shipping rate" subject:"cargo quote" subject:"cargo quotation" subject:"shipment inquiry" subject:"shipment quote" subject:"shipment quotation" subject:"ocean rate" subject:"air cargo" subject:"container rate" subject:FCL subject:LCL "freight quote" "freight quotation" "freight rates" "shipping quote" "shipping quotation" "cargo quotation" "air freight" "sea freight" "ocean freight" (subject:quotation {shipment shipping cargo container freight}) (subject:RFQ {freight shipping shipment cargo container})}',
      readStatus: "both",
    },
    options: { downloadAttachments: true },
  },
  { disabled: true },
);
const normalize = code(
  "Normalize Gmail message",
  230,
  -220,
  `const items = $input.all(), out = [];
for(let i=0;i<items.length;i++){
 const {json:m,binary}=items[i], sender=m.from?.value?.[0], attachments=[];
 if($execution.mode==='manual' || !sender?.address || m.from.value.length!==1 || (m.replyTo?.value?.length||0)>1)continue;
 const h=m.headers||{};
 if(h['list-id']||h['list-unsubscribe']||h['x-autoreply']||h['x-autorespond']||/bulk|junk|list/i.test(h.precedence||'')|| (h['auto-submitted']&&!/auto-submitted: *no$/i.test(h['auto-submitted']))) continue;
 const directRequest=!h['in-reply-to']&&!h.references&&!h['resent-from']&&m.to?.value?.length===1;
 const deliveredTo=m.to?.value?.[0]?.address?.toLowerCase();
 let total=0;
 for(const k of Object.keys(binary||{})){
  const buf=await this.helpers.getBinaryDataBuffer(i,k);
  total+=buf.length;
  if(total>6000000 || attachments.length>=29){attachments.push({name:'Oversized attachment - open the original in Gmail.txt',base64:'U2VlIEdtYWlsLg=='});break}
  attachments.push({name:binary[k].fileName||k,base64:buf.toString('base64')});
 }
 out.push({json:{messageId:m.id,threadId:m.threadId,directRequest,deliveredTo,email:sender?.address,name:sender?.name||sender?.address,replyTo:m.replyTo?.value?.[0]?.address||sender?.address,subject:m.subject||'(no subject)',body:m.text||m.snippet||'',received:m.date,attachments},pairedItem:{item:i}});
}
return out;`,
);
const receive = http("Register inbound job", "receive", 470, -220);
const queue = sql(
  "Verify queued job",
  710,
  100,
  "SELECT id AS job,kind FROM dispatch_queue WHERE id=$1::uuid",
  "={{ [$json.body?.job || $json.job] }}",
);
chain(gmail, normalize, receive, queue);
chain(webhook, queue);
const intake = iff("Inbound email?", 930, 100, "$json.kind === 'intake'");
const classify = http("AI classify and link thread", "classify", 1210, -200);
const check = code(
  "Validate classification",
  1450,
  -200,
  `return $input.all().map((item,i)=>{if(!['new','reply','duplicate','unrelated','review'].includes(item.json.route))throw Error('Unknown classification');return {json:item.json,pairedItem:{item:i}}})`,
);
const fresh = iff("New inquiry?", 1700, -200, "$json.route === 'new'");
const submit = iff("Review requested?", 1210, 150, "$json.kind === 'submit'");
const log = node("Response recorded", "noOp", 1, 1900, 60, {});
chain(queue, intake, classify, check, fresh);
link(intake, submit, 1);
link(fresh, log, 1);
const ack = http("Prepare acknowledgment", "ack", 2240, -170);
link(fresh, ack);
const extract = http("AI extract shipment", "extract", 0, 600);
const valid = code(
  "Validate required fields",
  255,
  600,
  `return $input.all().map(({json:v},i)=>({json:{...v,ready:!!v.shipment && ['origin','destination','mode','cargo','quantity'].every(k=>!!v.shipment[k]) && !v.shipment.missing?.length},pairedItem:{item:i}}))`,
);
const ready = iff("Shipment complete?", 510, 600, "$json.ready");
const rate = http("Find valid company rate", "rate", 770, 600);
const priced = iff("Approved rate?", 1020, 600, "$json.rate");
const math = code(
  "Calculate freight and margin",
  1270,
  600,
  `return $input.all().map(({json:v},i)=>{
 const r=v.rate,qty=Number(v.shipment.quantity),markup=Number(v.markup);
 if(!/^[A-Z]{3}$/.test(r.currency)||qty<=0||!Number.isFinite(markup))throw Error('Invalid pricing');
 const lines=[r.base,r.extra].map(v=>Math.round(Number(v)*qty*100));
 const cost=lines[0]+lines[1], sell=lines.reduce((s,c)=>s+Math.round(c*(1+markup/100)),0);
 return {json:{job:v.job,rate:r.id,cost:cost/100,sell:sell/100,profit:(sell-cost)/100,margin:(sell-cost)*100/sell},pairedItem:{item:i}}
})`,
);
const pdf = http("Save version and render PDF", "price", 1530, 600);
const manual = node("Employee work queue", "noOp", 1, 830, 760, {});
chain(extract, valid, ready, rate, priced, math, pdf);
link(ready, manual, 1);
link(priced, manual, 1);
const gate = http("Queue approval", "gateReview", 0, 1130);
const review = wait("Wait for decision", 265, 1130);
const decision = http(
  "Verify signed-in decision",
  "decision",
  530,
  1130,
  "$json.body",
);
const approved = iff("Version approved?", 795, 1130, "$json.approved");
const sendGate = http("Register send permission", "gateSend", 1060, 1130);
const pause = wait("Wait for send request", 1330, 1130);
const send = http(
  "Confirm approved version",
  "dispatch",
  1610,
  1130,
  "$json.body",
);
const stop = node("Close previous version", "noOp", 1, 1060, 1300, {});
chain(pdf, gate, review, decision, approved, sendGate, pause, send);
link(submit, gate);
link(approved, stop, 1);
const reply = http("Verify employee message", "dispatch", 1540, 175);
link(submit, reply, 1);
const outbox = iff("Local simulation?", 2480, 110, "$json.local");
for (const n of [send, ack, reply]) link(n, outbox);
const pack = code(
  "Attach stored document",
  2710,
  330,
  `const res=[];for(const [i,{json:m}] of $input.all().entries()){
const binary=m.pdf?{data:await this.helpers.prepareBinaryData(Buffer.from(m.pdf,'base64'),m.filename,'application/pdf')}:undefined;
res.push({json:m,binary,pairedItem:{item:i}})}return res`,
);
const thread = iff("Existing thread?", 2940, 330, "$json.replyId");
link(outbox, pack, 1);
chain(pack, thread);
function gmailSend(name, y, reply, pdf) {
  return node(
    name,
    "gmail",
    2.1,
    3600,
    y,
    {
      resource: "message",
      operation: reply ? "reply" : "send",
      ...(reply
        ? { messageId: "={{ $json.replyId }}" }
        : { sendTo: "={{ $json.to }}", subject: "={{ $json.subject }}" }),
      emailType: "text",
      message: "={{ $json.body }}",
      options: {
        ...(reply ? { replyToSenderOnly: true } : {}),
        appendAttribution: false,
        ...(pdf
          ? { attachmentsUi: { attachmentsBinary: [{ property: "data" }] } }
          : {}),
      },
    },
    { disabled: true, onError: "continueErrorOutput" },
  );
}
const replyType = iff("Reply with PDF?", 3250, 50, "$json.pdf");
const sendType = iff("Send with PDF?", 3250, 500, "$json.pdf");
const same = gmailSend("Gmail reply", -65, true, true),
  replyText = gmailSend("Gmail text reply", 145, true, false),
  newMail = gmailSend("Gmail send", 395, false, true),
  sendText = gmailSend("Gmail text send", 620, false, false);
link(thread, replyType);
link(thread, sendType, 1);
link(replyType, same);
link(replyType, replyText, 1);
link(sendType, newMail);
link(sendType, sendText, 1);
const record = http(
  "Record delivery receipt",
  "record",
  3900,
  -130,
  `{job:$('Local simulation?').item.json.job,id:$json.id,threadId:$json.threadId}`,
);
for (const n of [outbox, same, newMail, replyText, sendText]) link(n, record);
const error = http(
  "Flag delivery exception",
  "failure",
  3900,
  650,
  `{job:$('Local simulation?').item.json.job}`,
);
link(same, error, 1);
link(newMail, error, 1);
link(replyText, error, 1);
link(sendText, error, 1);
const acked = iff("Inquiry acknowledged?", 3190, -230, "$json.extract");
chain(record, acked, extract);
const clock = node("Hourly review", "scheduleTrigger", 1.2, 2250, 1130, {
  rule: { interval: [{ field: "hours", hoursInterval: 1 }] },
});
const due = sql(
  "Unanswered and in date",
  2600,
  1130,
  "SELECT id FROM due_tasks LIMIT 100",
);
const draft = http("AI draft and assign task", "draft", 2960, 1130);
const finish = node("Follow-up ready", "noOp", 1, 3340, 1130, {});
chain(clock, due, draft, finish);
const workflow = {
  name: "AI Freight Quotation Lifecycle Automation",
  id: "FreightDeskDemo1",
  active: false,
  nodes,
  connections,
  settings: {
    executionOrder: "v1",
    timezone: "Asia/Kolkata",
    saveDataSuccessExecution: "none",
    saveDataErrorExecution: "all",
    saveManualExecutions: false,
  },
};
fs.writeFileSync(
  "workflow/AI Freight Quotation Lifecycle Automation.json",
  JSON.stringify(workflow, null, 2),
);
