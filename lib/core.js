import pg from "pg";
import { z } from "zod";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { generatePDF } from "./document.js";
const root = globalThis;
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, Number);
export const pool = (root.freightDB ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
}));
export const one = async (db, q, p = []) => (await db.query(q, p)).rows[0];
export class Issue extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "Issue";
    this.status = status;
  }
}
export function check(ok, msg = "Invalid request", status = 400) {
  if (!ok) throw new Issue(msg, status);
}
export const live = () => process.env.MAIL_MODE === "confirm";
export const autoAck = () => live() && process.env.AUTO_ACK === "true";
export const day = (n = 0) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
export const amount = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
export async function tx(fn) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const r = await fn(db);
    await db.query("COMMIT");
    return r;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export const uid = z.string().uuid();
export const email = z.string().trim().toLowerCase().email().max(240);
const text = z.string().trim().max(250);
export const word = text.min(1);
export const validDate = z.iso.date();
const cost = z.coerce.number().min(0).max(999999999);
export const roles = [
  "Administrator",
  "Sales Employee",
  "Quotation Preparer",
  "Quotation Approver",
  "Operations Manager",
];
export function allow(user, action) {
  const privileged = ["Administrator", "Operations Manager"].includes(
    user.role,
  );
  const grant = {
    "Sales Employee": ["prepare", "send", "reply", "intake"],
    "Quotation Preparer": ["prepare", "rate", "intake"],
    "Quotation Approver": ["approve", "rateApprove"],
  };
  check(
    user.role === "Administrator" ||
      (action !== "admin" &&
        (privileged || grant[user.role]?.includes(action))),
    "Permission denied",
    403,
  );
}
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const equal = (a, b) =>
  !!b && timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
export async function password(value, salt = randomBytes(32).toString("hex")) {
  const key = await promisify(scrypt)(value, salt, 64);
  return salt + ":" + key.toString("hex");
}
export const configSchema = z.object({
  company: word,
  terms: word,
  payment: word,
  scope: word,
  exclusions: word,
  currency: z.string().regex(/^[A-Z]{3}$/),
  markup: z.coerce.number().min(0).max(500),
  validity: z.coerce.number().int().min(1).max(365),
  threshold: cost,
  followDays: z.coerce.number().int().min(1).max(120),
  ack: word,
  alerts: z.boolean(),
});
export async function config(db) {
  return configSchema.parse({
    company: "FreightDesk Logistics",
    terms: "Subject to space and equipment availability.",
    payment: "Net 30 days",
    scope: "Terminal to terminal",
    exclusions: "Duties, taxes, insurance and storage unless listed.",
    currency: "USD",
    markup: 20,
    validity: 14,
    threshold: 10000,
    followDays: 3,
    alerts: true,
    ack: "Thank you for your freight quotation request. We’ve received your email and will review your shipment details. Our team will get in touch with you shortly.",
    ...(await one(db, "select data from settings where id=1")).data,
  });
}
export const shipSchema = z.object({
  origin: text.default(""),
  destination: text.default(""),
  mode: z.enum(["Ocean", "Air", "Road", "Rail", ""]).default(""),
  equipment: text.default(""),
  cargo: text.default(""),
  quantity: z.coerce.number().int().min(0).max(100000).default(0),
  weight: text.default(""),
  volume: text.default(""),
  incoterm: text.default(""),
  departure: text.default(""),
  delivery: text.default(""),
  requirements: text.default(""),
  commodity: text.default(""),
  warnings: z.array(text).default([]),
  missing: z.array(text).default([]),
});
export function shipment(raw) {
  const s = shipSchema.parse(raw);
  const fields = [
    "origin",
    "destination",
    "mode",
    "cargo",
    "quantity",
    ...(s.mode === "Ocean" ? ["equipment"] : []),
  ];
  s.missing = [...new Set([...fields.filter((f) => !s[f]), ...s.missing])];
  if (s.origin && s.origin.toLowerCase() === s.destination.toLowerCase())
    s.missing.push("distinct destination");
  return s;
}
export const rateSchema = z.object({
  origin: word,
  destination: word,
  mode: z.enum(["Ocean", "Air", "Road", "Rail"]),
  equipment: text.default(""),
  currency: z.string().regex(/^[A-Z]{3}$/),
  base: cost.positive(),
  extra: cost.default(0),
  source: word,
  starts: validDate,
  expires: validDate,
  transit: text.default(""),
});
export async function rateFor(db, s) {
  return one(
    db,
    `select * from freight_rates where approved_by is not null and (not $5::boolean or not sample) and lower(origin)=lower($1) and lower(destination)=lower($2) and mode=$3 and lower(equipment)=lower($4) and starts<=current_date and expires>=current_date order by created_at desc limit 1`,
    [s.origin, s.destination, s.mode, s.equipment, live()],
  );
}
export function rateLines(r, qty, m) {
  return [r.base, r.extra]
    .map((x, i) => {
      const cents = Math.round(x * qty * 100);
      return {
        label: i ? "Carrier surcharges" : "Base freight",
        cost: cents / 100,
        sell: Math.round(cents * (1 + m / 100)) / 100,
      };
    })
    .filter((x) => x.cost > 0);
}
export async function activity(db, i, event, user, q, detail, exec) {
  await db.query(
    "insert into activities(inquiry_id,event,employee_id,quotation_id,detail,execution) values($1,$2,$3,$4,$5,$6)",
    [i, event, user, q, detail, exec],
  );
}
export async function status(db, i, state, q) {
  await db.query(
    "update inquiries set status=$2,updated_at=now() where id=$1",
    [i, state],
  );
  if (q)
    await db.query("update quotations set status=$2 where id=$1", [q, state]);
}
export async function customer(db, val) {
  return one(
    db,
    `insert into customers(name,email,company) values($1,$2,$3) on conflict(email) do update set email=excluded.email returning *`,
    [
      word.parse(val.name),
      email.parse(val.email),
      word.parse(val.company || val.name),
    ],
  );
}
export const baseQuery = `select i.*,c.name,c.email,c.company,u.name as owner,q.id as qid,q.cost,q.sell,q.currency,q.details,q.valid_until,q.approved_at,q.approved_by,q.sent_at,q.rate_id,q.created_at as prepared_at,p.name as preparer,r.expires as rate_expiry from inquiries i join customers c on c.id=i.customer_id join users u on u.id=i.owner_id left join quotations q on q.inquiry_id=i.id and q.version=i.version left join users p on p.id=q.prepared_by left join freight_rates r on r.id=q.rate_id`;
export async function get(db, id) {
  const i = await one(db, baseQuery + " where i.id=$1 for update of i", [
    uid.parse(id),
  ]);
  check(i, "Inquiry not found", 404);
  return i;
}
export function current(i, b) {
  check(
    (i.qid || null) === (b.qid || null) && i.version === b.version,
    "This version has changed. Refresh and try again.",
    409,
  );
}
export function unexpired(i) {
  check(
    i.valid_until >= day() && (!i.rate_expiry || i.rate_expiry >= day()),
    "Expired quote or rate. Create a revision.",
    409,
  );
}
export async function saveQuote(db, i, user, b, rate, execution) {
  const cfg = await config(db);
  const items = z
    .array(z.object({ label: word.max(54), cost, sell: cost }))
    .min(1)
    .max(8)
    .parse(b.lines);
  const costSum = amount(items.reduce((v, a) => v + a.cost, 0)),
    sell = amount(items.reduce((v, a) => v + a.sell, 0));
  check(costSum > 0 && sell > 0, "Both cost and sell totals must be positive.");
  const valid = validDate.parse(b.valid_until);
  check(
    valid >= day() && (!rate || valid <= rate.expires),
    "Validity must be within the current rate period.",
  );
  const currency = z
    .string()
    .regex(/^[A-Z]{3}$/)
    .parse(b.currency);
  check(!i.shipment.missing.length, "Complete the shipment first.");
  const details = {
    lines: items,
    source: rate?.source || "Manual pricing",
    transit: rate?.transit || "",
    terms: word.parse(b.terms || cfg.terms),
    payment: word.parse(b.payment || cfg.payment),
    scope: word.parse(b.scope || cfg.scope),
    exclusions: word.parse(b.exclusions || cfg.exclusions),
    company: cfg.company,
    shipment: i.shipment,
    customer: i.company,
    recipient: i.email,
    profit: amount(sell - costSum),
    margin: amount(((sell - costSum) * 100) / sell),
  };
  const q = await one(
    db,
    `insert into quotations(inquiry_id,version,status,prepared_by,rate_id,cost,sell,currency,valid_until,details) values($1,$2,'QUOTATION_DRAFT',$3,$4,$5,$6,$7,$8,$9) returning *`,
    [
      i.id,
      i.version + 1,
      user,
      rate?.id,
      costSum,
      sell,
      currency,
      valid,
      details,
    ],
  );
  for (const l of items)
    await db.query(
      "insert into quotation_line_items(quotation_id,label,cost,sell) values($1,$2,$3,$4)",
      [q.id, l.label, l.cost, l.sell],
    );
  await db.query(
    "update inquiries set version=$2,status='QUOTATION_DRAFT',updated_at=now() where id=$1",
    [i.id, q.version],
  );
  await activity(
    db,
    i.id,
    "Quotation draft generated",
    user,
    q.id,
    "Version " + q.version,
    execution,
  );
  await storePDF(db, { ...i, ...q, qid: q.id }, execution);
  return q;
}
export async function storePDF(db, i, exec) {
  const filename = "QT-" + i.num + "-v" + i.version + ".pdf";
  const data = await generatePDF(i);
  await db.query(
    "insert into documents(quotation_id,filename,data) values($1,$2,$3) on conflict do nothing",
    [i.qid, filename, data],
  );
  await activity(
    db,
    i.inquiry_id || i.id,
    "PDF generated",
    null,
    i.qid,
    filename,
    exec,
  );
}
export async function job(db, kind, user, i, data = {}) {
  return one(
    db,
    "insert into jobs(kind,employee_id,inquiry_id,quotation_id,data) values($1,$2,$3,$4,$5) returning id,kind",
    [kind, user, i?.id, i?.qid, data],
  );
}
