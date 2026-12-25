import assert from "node:assert/strict";
process.loadEnvFile();
process.env.AI_PROVIDER = "ollama";
const { modelStatus } = await import("../lib/model.js");
const { classify, extract, follow } = await import("../lib/ai.js");
const status = await modelStatus();
assert.ok(
  status.ready,
  "Start Ollama and confirm the configured model is available locally.",
);
const expected = "Ollama · " + status.name;
const plain =
  "Freight quotation request\nPlease quote ocean freight for two 40HC containers of cotton garments leaving Chennai for Singapore. Total weight is 8500 kg. FOB terms.";
const result = await classify(plain, false);
assert.equal(result.source, expected);
assert.equal(result.category, "Inquiry");
assert.ok(result.certain);
const s = await extract(plain);
assert.equal(s.extractedBy, expected);
assert.deepEqual(
  [s.origin, s.destination, s.quantity, s.equipment, s.mode, s.incoterm],
  ["Chennai", "Singapore", 2, "40HC", "Ocean", "FOB"],
);
assert.deepEqual(s.missing, []);
assert.match(s.cargo, /cotton garments/i);
assert.match(s.weight, /8500\s*kg/i);
const partial =
  "Shipping quote\nCan you price an urgent air shipment of spare parts weighing 600 kg to Paris?";
const uncertain = await classify(partial, false);
assert.equal(uncertain.source, expected);
assert.equal(uncertain.category, "Inquiry");
console.log("Incomplete request", uncertain);
const missing = await extract(partial);
assert.equal(missing.extractedBy, expected);
assert.equal(missing.quantity, 0);
assert.equal(missing.origin, "");
assert.ok(
  missing.missing.includes("quantity") && missing.missing.includes("origin"),
);
const reply = await classify(
  "We could accept your quotation if you lower the freight charge.",
  true,
);
assert.equal(reply.source, expected);
assert.ok(!["Acceptance", "Rejection"].includes(reply.category));
const draft = await follow({
  name: "Client",
  num: 1000,
  shipment: { origin: "Chennai", destination: "Singapore" },
  valid_until: "2027-01-15",
});
assert.equal(draft.source, expected);
assert.match(draft.body, /QT-1000/);
const saved = global.fetch;
const calls = [];
try {
  global.fetch = async (url) => {
    calls.push(String(url));
    throw Error("Simulated local outage");
  };
  const offline = await extract(
    "Origin: Chennai\nDestination: Singapore\nMode: Ocean\nCargo: Cotton garments\nEquipment: 40HC\nQuantity: 1",
  );
  assert.equal(offline.origin, "Chennai");
  assert.match(offline.extractedBy, /local rules/);
  assert.equal(calls.length, 1);
  assert.match(
    calls[0],
    /^http:\/\/(127\.0\.0\.1|host\.docker\.internal):11434\/api\/show$/,
  );
} finally {
  global.fetch = saved;
}
console.log(
  "PASS",
  expected,
  "· inquiry, natural language extraction, incomplete fields, conditional reply, follow-up and local-only fallback. No emails or database writes.",
);
