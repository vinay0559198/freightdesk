import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { actual, calc, idOf, route } from "../app/shared/format.js";
import { allow, autoAck, Issue, rateLines } from "../lib/core.js";
import { classify, extract } from "../lib/ai.js";

process.env.AI_PROVIDER = "rules";

test("the sample inquiry is complete and ready for a rate lookup", async () => {
  const body = readFileSync("examples/inquiry.txt", "utf8");
  assert.equal((await classify(body, false)).category, "Inquiry");
  const shipment = await extract(body);
  assert.equal(route({ shipment }), "Chennai → Singapore");
  assert.equal(shipment.mode, "Ocean");
  assert.equal(shipment.equipment, "40HC");
  assert.equal(shipment.quantity, 1);
  assert.equal(shipment.weight, "8500 kg");
  assert.deepEqual(shipment.missing, []);
});

test("an incomplete request needs details before pricing", async () => {
  const shipment = await extract("Freight quotation request\nMode: Ocean");
  for (const field of [
    "origin",
    "destination",
    "equipment",
    "quantity",
    "cargo",
  ]) {
    assert.ok(shipment.missing.includes(field), field);
  }
});

test("cost, markup and gross margin stay distinct", () => {
  const lines = rateLines({ base: 1000, extra: 50 }, 2, 20);
  assert.deepEqual(lines, [
    { label: "Base freight", cost: 2000, sell: 2400 },
    { label: "Carrier surcharges", cost: 100, sell: 120 },
  ]);
  assert.equal(calc(lines[0]), "16.7%");
  assert.equal(calc({ sell: 0, cost: 1000 }), "—");
});

test("the workspace distinguishes inquiries, expired quotes and accepted deals", () => {
  const record = { num: 82, status: "APPROVED", valid_until: "2000-01-01" };
  assert.equal(idOf(record), "IN-82");
  assert.equal(idOf({ ...record, qid: "q" }), "QT-82");
  assert.equal(actual(record), "EXPIRED");
  assert.equal(actual({ ...record, status: "ACCEPTED" }), "ACCEPTED");
});

test("only authorized reviewers can approve a quote or resolve a response", () => {
  for (const role of ["Sales Employee", "Quotation Preparer"]) {
    assert.throws(
      () => allow({ role }, "approve"),
      (error) => error instanceof Issue && error.status === 403,
    );
  }
  for (const role of [
    "Quotation Approver",
    "Operations Manager",
    "Administrator",
  ]) {
    assert.doesNotThrow(() => allow({ role }, "approve"));
  }
});

test("automatic thanks require both live delivery and explicit opt-in", () => {
  process.env.MAIL_MODE = "sandbox";
  process.env.AUTO_ACK = "true";
  assert.equal(autoAck(), false);
  process.env.MAIL_MODE = "confirm";
  process.env.AUTO_ACK = "false";
  assert.equal(autoAck(), false);
  process.env.AUTO_ACK = "true";
  assert.equal(autoAck(), true);
});

test("the portable workflow starts inactive with two waits and Gmail disabled", () => {
  const workflow = JSON.parse(
    readFileSync(
      "workflow/AI Freight Quotation Lifecycle Automation.json",
      "utf8",
    ),
  );
  assert.equal(workflow.active, false);
  const nodes = workflow.nodes;
  assert.equal(
    nodes.filter((node) => node.type === "n8n-nodes-base.wait").length,
    2,
  );
  const gmail = nodes.filter((node) =>
    node.type.toLowerCase().includes("gmail"),
  );
  assert.equal(gmail.length, 5);
  for (const node of gmail) {
    assert.ok(node.disabled);
    assert.ok(!node.credentials);
  }
});
