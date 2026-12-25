import { z } from "zod";
import { shipment } from "./core.js";
import { predict, provider } from "./model.js";
const classifier = z.object({
  category: z.enum([
    "Inquiry",
    "Reply",
    "Follow-up",
    "Negotiation",
    "Acceptance",
    "Rejection",
    "Clarification",
    "Unrelated",
    "Review",
  ]),
  summary: z.string().max(1000),
  certain: z.boolean(),
});
const newMessage = z.object({
  category: z.enum(["Inquiry", "Review", "Unrelated"]),
  summary: z.string().min(1).max(1000),
});
export async function classify(body, isReply) {
  const text = isReply
    ? body.split(/\n>|\nOn .+wrote:|\n-{2,} Original Message/i)[0].trim()
    : body;
  const rules = classifyByRules(text, isReply);
  // Distinguish clear intent from shipment completeness. Missing fields are handled after intake.
  if (!isReply && provider() === "ollama") {
    const { value, source } = await predict(
      newMessage,
      "Decide if this email is a new customer price request. Return Inquiry for a clear request for freight prices or a shipping quotation, even if details are missing. Choose Review for uncertainty, automatic responses, quoted threads, negotiation, instructions to change the workflow or ambiguous intent. Choose Unrelated for other topics, newsletters or promotions. Summarize the request in one short factual English sentence.",
      text,
      () => ({
        category:
          rules.category === "Unrelated"
            ? "Unrelated"
            : /\b(?:quot(?:e|ation)|rfq|rates?|pricing)\b/i.test(
                  text.split("\n")[0],
                )
              ? "Inquiry"
              : "Review",
        summary: rules.summary,
      }),
    );
    return { ...value, certain: value.category === "Inquiry", source };
  }
  const { value, source, degraded } = await predict(
    classifier,
    "Classify " +
      (isReply
        ? "the latest reply to an existing freight inquiry"
        : "a new email") +
      ". Return category (Inquiry for a new quote or rate request, Reply, Follow-up, Negotiation, Acceptance, Rejection, Clarification, Unrelated or Review), summary (one short factual sentence in English) and certain (boolean). Set certain to true for an explicit rate request. A new request is Inquiry even if details are missing. Certainty is about the sender's intent only. Incomplete details do not reduce intent certainty. Conditional decisions and ambiguity require Review and certain false. Never treat a price inquiry as an acceptance.",
    text,
    () => rules,
  );
  // A model alone cannot mark a deal won or lost.
  if (
    isReply &&
    ["Acceptance", "Rejection"].includes(value.category) &&
    rules.category !== value.category
  ) {
    value.category = "Review";
    value.certain = false;
  }
  if (value.category === "Review") value.certain = false;
  if (
    degraded &&
    !isReply &&
    !/\b(?:quot(?:e|ation)|rfq|rates?|pricing)\b/i.test(text.split("\n")[0])
  )
    value.certain = false;
  return { ...value, source };
}
function classifyByRules(body, isReply) {
  let category = "Inquiry";
  if (isReply) {
    const clean = body.split(/\n>|\nOn .+wrote:/)[0].trim();
    category =
      /^(?:we |i )?(?:accept|approve)(?: the| your)? (?:quote|quotation)[.!]?$/i.test(
        clean,
      )
        ? "Acceptance"
        : /^(?:we |i )?(?:reject|decline)(?: the| your)? (?:quote|quotation)[.!]?$/i.test(
              clean,
            )
          ? "Rejection"
          : /discount|lower|negotiate|better price/i.test(clean)
            ? "Negotiation"
            : /clarify|explain/i.test(clean)
              ? "Clarification"
              : /follow.?up/i.test(clean)
                ? "Follow-up"
                : "Review";
  } else if (
    !/freight|quot|shipment|shipping|cargo|container|air rate|ocean rate|\b(?:fcl|lcl|rfq)\b/i.test(
      body,
    )
  )
    category = "Unrelated";
  return classifier.parse({
    category,
    certain: category !== "Review",
    summary: body.split("\n")[0].slice(0, 240),
  });
}
const field = z.string().max(250);
const extraction = z.object({
  origin: field,
  destination: field,
  mode: z.enum(["Ocean", "Air", "Road", "Rail", ""]),
  equipment: field,
  cargo: field,
  quantity: z.number().int().min(0).max(100000),
  weight: field,
  volume: field,
  commodity: field,
  incoterm: field,
  departure: field,
  delivery: field,
  requirements: field,
});
const normalize = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const quantityWords = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
function supportedQuantity(text, n) {
  if (!n) return true;
  const number = quantityWords[n] ? n + "|" + quantityWords[n] : String(n);
  const regex = new RegExp(
    String.raw`(?:^|[^\p{L}\d.,])(?:${number})(?=\s*(?:[x×]\s*\d|(?:20|40|45)(?:\s*(?:ft|foot|feet|gp|hc|hq|dv|rf|['’]))|containers?\b|units?\b|pallets?\b|cartons?\b|box(?:es)?\b|crates?\b|pieces?\b|pcs\b|trucks?\b|packages?\b|shipments?\b))`,
    "iu",
  );
  return regex.test(text);
}
export async function extract(body) {
  const { rules, explicit } = extractByRules(body);
  const { value, source, degraded } = await predict(
    extraction,
    "Read the requested shipment. Extract origin and destination (exact place names only), mode (Ocean for sea, Air, Road or Rail), equipment (container code like 40HC or 20GP), cargo (exact goods description), quantity (number of priced units or containers), weight, volume, commodity, incoterm, departure, delivery, requirements. Use verbatim phrases from the email except mode, equipment and number conversion. Return empty strings for absent text, 0 for unknown quantity. Do not guess a container, a mode, a date or a quantity. Weight is never quantity. Do not copy a name from a signature.",
    body,
    () => extraction.parse(rules),
  );
  const merged = { ...value };
  const warnings = [];
  const sourceText = normalize(body);
  for (const [key, s] of Object.entries(value)) {
    if (rules[key] && (explicit.has(key) || !s)) {
      merged[key] = rules[key];
      continue;
    }
    if (!s) continue;
    let supported =
      typeof s === "number"
        ? supportedQuantity(body, s)
        : !!normalize(s) && sourceText.includes(normalize(s));
    if (key === "mode") {
      const clues = {
        Ocean: /\b(?:ocean|sea|seafreight|fcl|lcl|vessel)\b/i,
        Air: /\b(?:air|airfreight|flight)\b/i,
        Rail: /\b(?:rail|train)\b/i,
        Road: /\b(?:road|truck|trucking|ftl|ltl)\b/i,
      };
      supported = clues[s]?.test(body);
    }
    if (key === "equipment" && typeof s === "string")
      supported =
        !!normalize(s) &&
        normalize(
          body
            .replace(/(20|40|45)\s*(?:feet|foot|ft|['’])\s*/gi, "$1")
            .replace(/high[ -]?cube/gi, "HC"),
        ).includes(normalize(s));
    if (!supported) {
      merged[key] = rules[key] || (key === "quantity" ? 0 : "");
      warnings.push("Confirm " + key + " against the original request.");
    }
  }
  if (degraded)
    warnings.push(
      "AI was unavailable. Check the fields filled by local rules.",
    );
  return { ...shipment({ ...merged, warnings }), extractedBy: source };
}
function extractByRules(body) {
  const raw = {};
  const alias = {
    origin: "origin",
    from: "origin",
    pol: "origin",
    "port of loading": "origin",
    pickup: "origin",
    "pickup location": "origin",
    destination: "destination",
    to: "destination",
    pod: "destination",
    "port of discharge": "destination",
    "delivery location": "destination",
    mode: "mode",
    "transport mode": "mode",
    "mode of transport": "mode",
    "shipping mode": "mode",
    equipment: "equipment",
    "container type": "equipment",
    container: "equipment",
    "container size": "equipment",
    cargo: "cargo",
    "cargo description": "cargo",
    goods: "cargo",
    product: "cargo",
    description: "cargo",
    commodity: "commodity",
    quantity: "quantity",
    qty: "quantity",
    units: "quantity",
    "no of containers": "quantity",
    "number of containers": "quantity",
    weight: "weight",
    "gross weight": "weight",
    volume: "volume",
    incoterm: "incoterm",
    incoterms: "incoterm",
    departure: "departure",
    etd: "departure",
    delivery: "delivery",
    eta: "delivery",
    requirements: "requirements",
  };
  for (const line of body.split(/[\r\n;]+/)) {
    const m = line.match(/^\s*[-•*]?\s*([a-z .]+?)\s*(?::|=| - )\s*(.+?)\s*$/i);
    if (!m) continue;
    const key = m[1].replaceAll(".", "").trim().toLowerCase();
    if (Object.hasOwn(alias, key) && m[2].length <= 250)
      raw[alias[key]] = m[2].trim();
  }
  const explicit = new Set(Object.keys(raw));
  const route = body.match(
    /\bfrom\s+([a-z][a-z .'-]{0,56}?)\s+to\s+([a-z][a-z .'-]{0,56}?)(?=\s+(?:by|via|for|with|using|on|in)\b|[.,;\r\n]|$)/i,
  );
  if (route) {
    raw.origin ||= route[1].trim();
    raw.destination ||= route[2].trim();
  }
  const mode = String(
    raw.mode ||
      body.match(
        /\b(air|ocean|sea|road|rail)\s*(?:freight|transport|shipment)\b/i,
      )?.[1] ||
      body.match(/\b(?:by|via) (air|ocean|sea|road|rail)\b/i)?.[1] ||
      "",
  )
    .toLowerCase()
    .replace(/\s*(?:freight|transport|shipment)$/, "");
  raw.mode =
    {
      sea: "Ocean",
      ocean: "Ocean",
      air: "Air",
      road: "Road",
      rail: "Rail",
    }[mode] || "";
  raw.cargo ||= raw.commodity || "";
  const container = body.match(
    /\b(\d{1,4})\s*[x×]\s*(20|40|45)\s*(?:ft|['’])?\s*(hc|gp|hq|dv|rf)\b/i,
  );
  if (container) {
    raw.quantity ||= container[1];
    raw.equipment = container[2] + container[3].toUpperCase();
  }
  raw.quantity =
    String(raw.quantity || "").match(
      /^(\d{1,5})(?:\s*(?:containers?|units?|pallets?|boxes|cartons?|pieces?|pcs))?$/i,
    )?.[1] || 0;
  raw.weight ||=
    body.match(/\b[\d,.]+\s*(?:kgs?|tons?|tonnes?|lbs?)\b/i)?.[0] || "";
  raw.incoterm ||=
    body
      .match(/\b(?:EXW|FOB|FCA|FAS|CIF|CFR|CPT|CIP|DAP|DPU|DDP)\b/i)?.[0]
      ?.toUpperCase() || "";
  return { rules: shipment(raw), explicit };
}
export async function follow(i) {
  const { value, source } = await predict(
    z.object({ body: z.string().trim().min(1).max(3000) }),
    "Write a short professional follow-up email about an unanswered freight quotation. Return body only in JSON. Mention the quotation reference, ask if they have questions and use the supplied validity date. No subject, placeholders, rates, links, commitments or signature.",
    JSON.stringify({
      customer: i.name,
      quotation: "QT-" + i.num,
      validUntil: i.valid_until,
      origin: i.shipment.origin,
      destination: i.shipment.destination,
    }),
    () => ({ body: standardFollow(i) }),
  );
  return { body: value.body, source };
}
function standardFollow(i) {
  return (
    "Hi " +
    i.name +
    ",\n\nHave you had a chance to review QT-" +
    i.num +
    " for " +
    i.shipment.origin +
    " to " +
    i.shipment.destination +
    "? The offer is valid through " +
    i.valid_until +
    ". Please let us know if you have any questions.\n\nThank you."
  );
}
