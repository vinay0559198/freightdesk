import { login, act, quote, request, state } from "./client.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
await login();
assert.equal((await state()).live, false);
const get = async (id) => (await state()).list.find((i) => i.id === id);
const s = {
  name: "Sam Perry",
  email: "sam@seabrook.example",
  company: "Seabrook Exports",
  origin: "Osaka",
  destination: "Seattle",
  mode: "Ocean",
  equipment: "20GP",
  quantity: 1,
  cargo: "Tools",
  valid_until: new Date(Date.now() + 604800000).toISOString().slice(0, 10),
  lines: [{ label: "Freight", cost: 1200, sell: 1500 }],
  currency: "USD",
};
const manual = await act("create", s);
let ref = await quote(manual.id);
await act("submit", ref);
await act("revision", { ...ref, reason: "Confirm surcharge." });
assert.equal((await get(ref.id)).status, "REVISION_REQUESTED");
await act("edit", {
  ...s,
  ...ref,
  lines: [...s.lines, { label: "Surcharge", cost: 100, sell: 120 }],
});
ref = await quote(ref.id);
assert.equal(ref.version, 2);
await act("submit", ref);
await act("reject", { ...ref, reason: "Rate unavailable." });
assert.equal((await get(ref.id)).status, "REJECTED");
await act("send", ref, 409);
const inquiry = await act("intake", {
  ...s,
  subject: "Freight inquiry",
  body: "Please quote freight.\nOrigin: Osaka",
});
ref = await quote(inquiry.id);
assert.equal((await get(ref.id)).status, "NEEDS_INFORMATION");
await act("reply", {
  ...ref,
  body: "Could you confirm your cargo and destination?",
});
assert.equal((await request("detail/" + ref.id)).emails.length, 3);
await act("edit", { ...s, ...ref });
ref = await quote(ref.id);
await act("submit", ref);
await act("approve", ref);
await act("edit", { ...s, ...ref });
ref = await quote(ref.id);
assert.equal((await get(ref.id)).approved_at, null);
await act("send", ref, 409);
await act("submit", ref);
await act("approve", ref);
await act("send", ref);
await act("draftFollow", ref);
await act("follow", { ...ref, body: "Any updates on the shipment?" });
assert.equal(
  (await request("detail/" + ref.id)).emails.at(-1).category,
  "Follow-up",
);
await act("simulate", {
  ...ref,
  body: "We might accept if you can ship earlier.",
});
assert.equal((await get(ref.id)).status, "RESPONSE_REVIEW_REQUIRED");
await act("resolve", { ...ref, choice: "NEGOTIATION" });
assert.equal((await get(ref.id)).status, "NEGOTIATION");
const base = process.env.APP_ORIGIN + "/api/";
for (const [path, method, status] of [
  ["state", "GET", 401],
  ["pdf/" + ref.qid, "GET", 401],
  ["engine/dispatch", "POST", 403],
  ["action", "POST", 403],
]) {
  const r = await fetch(base + path, {
    method,
    body: method === "POST" ? "{}" : undefined,
  });
  assert.equal(r.status, status);
}
const data = await state();
assert.ok(data.online);
assert.ok(!JSON.stringify(data).includes("webhook-waiting"));
assert.ok(!JSON.stringify(data).includes(process.env.ENGINE_KEY));
console.log(
  "Passed revision, rejection, manual pricing, missing details, replies, approval invalidation, follow-up, ambiguous response and access checks",
);
