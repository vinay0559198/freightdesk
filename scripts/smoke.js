import { login, state, act, quote, request } from "./client.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
await login();
assert.equal((await state()).live, false);
const messageId = randomUUID();
const mail = {
  name: "Mia Patel",
  email: "mia@northwind.example",
  company: "Northwind Trading",
  subject: "Freight quote request",
  body: "Origin: Shanghai\nDestination: Rotterdam\nCargo: Furniture\nMode: Ocean\nEquipment: 40HC\nQuantity: 1\nWeight: 9,400 kg\nIncoterm: FOB",
  messageId,
};
const res = await act("intake", mail);
if (!res.id) {
  console.log(
    "Pending",
    (await state()).jobs.slice(0, 2),
    (await state()).logs.slice(0, 4),
  );
  throw Error("No inquiry returned");
}
let i = await quote(res.id);
assert.equal(i.version, 1);
const original = i;
assert.ok(
  (await request("pdf/" + i.qid)).subarray(0, 5).equals(Buffer.from("%PDF-")),
);
await act("send", i, 409);
await act("intake", mail);
assert.equal((await request("detail/" + i.id)).emails.length, 2);
await act("edit", {
  ...i,
  origin: "Shanghai",
  destination: "Rotterdam",
  mode: "Ocean",
  equipment: "40HC",
  quantity: 1,
  cargo: "Furniture",
  lines: [{ label: "Ocean freight", cost: 2560, sell: 3150 }],
  valid_until: new Date(Date.now() + 604800000).toISOString().slice(0, 10),
  currency: "USD",
});
i = await quote(i.id);
await act("submit", i);
await quote(i.id);
await act("approve", original, 409);
await act("approve", i);
await quote(i.id);
assert.equal((await request("detail/" + i.id)).emails.length, 2);
await act("send", i);
await quote(i.id);
await act("send", i, 409);
await act("simulate", { ...i, body: "We accept the quotation." });
await quote(i.id);
const detail = await request("detail/" + i.id);
assert.equal(detail.emails.length, 4);
assert.equal(
  (await state()).list.find((x) => x.id === i.id).status,
  "ACCEPTED",
);
console.log(
  "Passed. All delivery simulated.",
  detail.logs.map((x) => x.event),
);
