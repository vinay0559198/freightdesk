// A self-contained demonstration. Never load .env or dispatch a job.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
process.env.AI_PROVIDER = "rules";
global.fetch = async () => {
  throw Error("The offline demo cannot make network requests.");
};
const { classify, extract } = await import("../lib/ai.js");
const { generatePDF } = await import("../lib/document.js");
const { amount, pool } = await import("../lib/core.js");
try {
  const body = await readFile("examples/inquiry.txt", "utf8");
  const { category } = await classify(body, false);
  const shipment = await extract(body);
  assert.equal(category, "Inquiry");
  assert.deepEqual(shipment.missing, []);
  assert.deepEqual(
    [
      shipment.origin,
      shipment.destination,
      shipment.quantity,
      shipment.equipment,
    ],
    ["Chennai", "Singapore", 1, "40HC"],
  );
  const lines = [{ label: "Ocean freight", cost: 1000, sell: 1200 }];
  const sell = amount(lines.reduce((total, x) => total + x.sell, 0));
  const bytes = await generatePDF({
    num: 1042,
    version: 1,
    sell,
    currency: "USD",
    valid_until: "2027-01-31",
    details: {
      lines,
      shipment,
      company: "FreightDesk   /   DEMO",
      customer: "Harbor Textiles",
      recipient: "ops@harbor.example",
      transit: "",
      scope: "Port to port",
      exclusions: "Duties, taxes, insurance and local delivery.",
      payment: "No payment due. This is a demonstration.",
      terms:
        "Illustrative price only. This document is not a commercial offer.",
    },
  });
  assert.ok(bytes.subarray(0, 4).equals(Buffer.from("%PDF")));
  const path = "examples/quotation.pdf";
  await writeFile(path, bytes);
  console.log({
    category,
    origin: shipment.origin,
    destination: shipment.destination,
    equipment: shipment.equipment,
    cargo: shipment.cargo,
    weight: shipment.weight,
    sell,
    currency: "USD",
    path,
  });
  console.log("Demo PDF created. No database, mailbox or AI server used.");
} finally {
  await pool.end();
}
