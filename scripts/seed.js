import { routes } from "./rates.js";
import { login, act, state } from "./client.js";
import { randomUUID } from "node:crypto";
process.loadEnvFile();
const { pool, day, tx, one, customer, shipment, rateLines } =
  await import("../lib/core.js");
const { generatePDF } = await import("../lib/document.js");
if (process.env.MAIL_MODE !== "sandbox")
  throw Error("Fixtures require sandbox mode.");
await login();
const admin = (await state()).user;
const names = [
  "Atlas Industries",
  "Meridian Global",
  "Apex Logistics",
  "Vertex Motors",
  "Horizon Textiles",
  "Pioneer Foods",
  "Orbit Electronics",
  "Summit Trading",
  "Nova Chemicals",
  "Cobalt Systems",
  "Acme Manufacturing",
  "Lumen Imports",
  "Zenith Home",
  "Evergreen Retail",
  "Haven Supply",
  "Keystone Goods",
];
const people = [
  "Olivia Martin",
  "Sofia Chen",
  "James Kim",
  "Ravi Sharma",
  "Ayesha Ali",
  "Noah Davis",
  "Evelyn Wilson",
  "Henry Tan",
];
const goods = [
  "Machine parts",
  "Cotton garments",
  "Components",
  "Automotive parts",
  "Home textiles",
  "Packaged food",
  "Consumer electronics",
  "Kitchenware",
];
const company = (n) => ({
  company: names[n % 16],
  email: "shipping@" + names[n % 16].split(" ")[0].toLowerCase() + ".example",
  name: people[n % 8],
});
const details = (r, n) => ({
  origin: r[0],
  destination: r[1],
  mode: r[2],
  equipment: r[3],
  quantity: 1,
  cargo: goods[n % 8],
  incoterm: "FOB",
  weight: (n % 6) + 1 + ",200 kg",
});
const body = (s) =>
  "Please provide a freight quotation for the following shipment.\n\n" +
  Object.entries(s)
    .map(([k, v]) => k[0].toUpperCase() + k.slice(1) + ": " + v)
    .join("\n") +
  "\n\nThank you.";
if (
  !(
    await pool.query(
      "select 1 from users where email='maya@freightdesk.example'",
    )
  ).rowCount
)
  await tx(async (d) => {
    const staff = [admin];
    for (const [name, role] of [
      ["Maya Singh", "Sales Employee"],
      ["Daniel Lee", "Quotation Preparer"],
      ["Priya Shah", "Quotation Approver"],
      ["Alex Chen", "Operations Manager"],
    ]) {
      staff.push(
        await one(
          d,
          "insert into users(name,role,email) values($1,$2,$3) returning *",
          [
            name,
            role,
            name.split(" ")[0].toLowerCase() + "@freightdesk.example",
          ],
        ),
      );
    }
    const inbound = [
      9, 13, 10, 16, 11, 14, 18, 14, 13, 17, 15, 18, 12, 19, 17, 11, 16, 13, 20,
      17, 24, 19, 16, 25, 22, 27, 21, 18, 26, 29,
    ];
    let n = 0;
    for (let index = 0; index < inbound.length; index++) {
      const total = inbound[index],
        days = (29 - index) * 2;
      for (let step = 0; step < total; step++) {
        const age = days + (step % 2),
          time = new Date(
            Date.now() - age * 86400000 - (step + 2) * 1300000 - 2700000,
          );
        if (index === 29 && step < 13) continue;
        const stamp = (delta = 0) => new Date(time.getTime() + delta * 60000);
        const owner = staff[n % staff.length],
          r = routes[(n * 7) % 10],
          s = shipment(details(r, n)),
          c = await customer(d, company(n)),
          thread = randomUUID();
        const sent =
          step < Math.round(total * (0.64 + 0.1 * Math.sin(index * 2)));
        const status = sent
          ? n % 5 < 2
            ? "ACCEPTED"
            : n % 5 === 2
              ? "LOST"
              : age > 14
                ? "SENT"
                : age <= 2
                  ? "SENT"
                  : "NEGOTIATION"
          : "QUOTATION_DRAFT";
        const i = await one(
          d,
          "insert into inquiries(customer_id,owner_id,shipment,status,summary,created_at,updated_at,version) values($1,$2,$3,$4,$5,$6,$7,1) returning *",
          [
            c.id,
            owner.id,
            s,
            status,
            s.mode +
              " freight from " +
              s.origin +
              " to " +
              s.destination +
              " for " +
              s.cargo.toLowerCase() +
              ".",
            time,
            stamp(24),
          ],
        );
        const subject =
          s.mode + " freight · " + s.origin + " to " + s.destination;
        const lines = rateLines(
          { base: Number(r[5]) + (n % 9) * 60, extra: r[6] },
          1,
          20,
        );
        const cost = lines.reduce((sum, l) => sum + l.cost, 0),
          sell = lines.reduce((sum, l) => sum + l.sell, 0);
        const snapshot = {
          customer: c.company,
          recipient: c.email,
          company: "FreightDesk Logistics",
          lines,
          source: r[4],
          transit: r[7],
          payment: "Net 30 days",
          scope: "Terminal to terminal",
          terms: "Subject to space and equipment availability.",
          exclusions: "Duties, taxes and insurance.",
          shipment: s,
          profit: sell - cost,
          margin: 16.67,
        };
        const q = await one(
          d,
          `insert into quotations(inquiry_id,version,status,prepared_by,cost,sell,currency,valid_until,details,approved_by,approved_at,sent_at,created_at) values($1,1,$2,$3,$4,$5,'USD',$6,$7,$8,$9,$10,$11) returning *`,
          [
            i.id,
            status,
            owner.id,
            cost,
            sell,
            day(14 - age),
            snapshot,
            sent ? staff[3].id : null,
            sent ? stamp(10) : null,
            sent ? stamp(15) : null,
            stamp(5),
          ],
        );
        for (const l of lines)
          await d.query(
            "insert into quotation_line_items(quotation_id,label,cost,sell,created_at) values($1,$2,$3,$4,$5)",
            [q.id, l.label, l.cost, l.sell, stamp(5)],
          );
        await d.query(
          "insert into documents(quotation_id,filename,data,created_at) values($1,$2,$3,$4)",
          [
            q.id,
            "QT-" + i.num + "-v1.pdf",
            await generatePDF({ ...q, num: i.num }),
            stamp(6),
          ],
        );
        const mail = async (out, category, content, min) =>
          d.query(
            `insert into emails(message_id,thread_id,customer_id,inquiry_id,quotation_id,direction,sender,recipient,subject,body,category,result,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              randomUUID(),
              thread,
              c.id,
              i.id,
              min > 4 ? q.id : null,
              out ? "out" : "in",
              out ? process.env.MAIL_FROM : c.email,
              out ? c.email : process.env.MAIL_FROM,
              subject,
              content,
              category,
              out ? "Simulated" : "Received",
              stamp(min),
            ],
          );
        await mail(false, "Inquiry", body(details(r, n)), 0);
        await mail(
          true,
          "Acknowledgment",
          "Thank you. We are reviewing your shipment details.",
          1,
        );
        if (sent) {
          await mail(
            true,
            "Quotation",
            "Please find attached our quotation QT-" + i.num + ".",
            15,
          );
          await d.query(
            "insert into approvals(quotation_id,employee_id,action,created_at) values($1,$2,'approve',$3)",
            [q.id, staff[3].id, stamp(10)],
          );
          if (status !== "SENT")
            await mail(
              false,
              status === "ACCEPTED"
                ? "Acceptance"
                : status === "LOST"
                  ? "Rejection"
                  : "Negotiation",
              status === "ACCEPTED"
                ? "We accept the quotation."
                : status === "LOST"
                  ? "We decline the quotation."
                  : "Can you offer a better price?",
              24,
            );
          else if (age <= 2)
            await d.query(
              "insert into follow_ups(quotation_id,owner_id,due,status,draft) values($1,$2,$3,$4,$5)",
              [
                q.id,
                owner.id,
                day(n % 2 ? 1 : 0),
                n % 2 ? "Scheduled" : "Pending",
                n % 2
                  ? null
                  : "Hi " +
                    c.name +
                    ",\n\nDo you have any questions about quotation QT-" +
                    i.num +
                    "? We look forward to hearing from you.",
              ],
            );
        }
        const history = [
          "Inquiry received",
          "Acknowledgment sent",
          "Shipment details extracted",
          "Pricing prepared",
          "Quotation draft generated",
          "PDF generated",
          ...(sent
            ? [
                "Submitted for approval",
                "Approved",
                "Quotation sent",
                ...(status === "SENT"
                  ? ["Follow-up scheduled"]
                  : ["Customer response · " + status.toLowerCase()]),
              ]
            : []),
        ];
        for (const [k, event] of history.entries())
          await d.query(
            "insert into activities(inquiry_id,quotation_id,employee_id,event,created_at) values($1,$2,$3,$4,$5)",
            [
              i.id,
              k >= 4 ? q.id : null,
              k === 7 ? staff[3].id : k === 6 || k === 8 ? owner.id : null,
              event,
              stamp([0, 1, 2, 4, 5, 6, 8, 10, 15, 24][k]),
            ],
          );
        n++;
      }
    }
    console.log("Historical fixtures", n);
  });
const list = (await state()).list;
if (!list.some((i) => i.status === "PENDING_APPROVAL")) {
  for (let n = 18; n >= 0; n--) {
    const s = details(routes[n % 10], n);
    if (n === 12 || n === 13) s.destination = "";
    if (n >= 14) s.destination = "Antwerp";
    const r = await act("intake", {
      ...company(n),
      subject:
        "Freight inquiry · " + s.origin + " to " + (s.destination || "TBC"),
      body: body(s),
    });
    if (!r.id) throw Error("Check n8n");
    const i = await oneFromPool(r.id);
    const ref = { id: i.id, version: i.version, qid: i.qid };
    if (n === 4 || n === 2 || n === 1 || n === 7 || n === 9) {
      await act("approve", ref);
      if (n === 1 || n === 7 || n === 9) await act("send", ref);
      if (n === 7)
        await act("simulate", { ...ref, body: "We accept the quote." });
    }
  }
}
async function oneFromPool(id) {
  return (
    await pool.query(
      "select i.id,i.version,q.id as qid from inquiries i left join quotations q on i.id=q.inquiry_id where i.id=$1",
      [id],
    )
  ).rows[0];
}
console.log("Sandbox ready");
await pool.end();
