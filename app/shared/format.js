export const fmt = (d, time = false) =>
  d
    ? new Date(d).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        ...(time
          ? { hour: "numeric", minute: "2-digit" }
          : { year: "numeric" }),
      })
    : "—";
export const date = (n = 0) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
export const money = (a, c = "USD", full = false) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: c || "USD",
    maximumFractionDigits: full ? 2 : 0,
    minimumFractionDigits: full ? 2 : 0,
  }).format(a);
export const initials = (s) =>
  s
    .split(" ")
    .map((k) => k[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
export const pretty = (s) =>
  s[0] + s.slice(1).toLowerCase().replaceAll("_", " ");
export const idOf = (i) => (i.qid ? "QT-" + i.num : "IN-" + i.num);
export const route = (i) =>
  [i.shipment.origin || "TBC", i.shipment.destination || "TBC"].join(" → ");
export const calc = (i) =>
  i.sell ? (((i.sell - i.cost) * 100) / i.sell).toFixed(1) + "%" : "—";
export const actual = (i) =>
  i.valid_until &&
  i.valid_until < date() &&
  !["ACCEPTED", "LOST", "REJECTED"].includes(i.status)
    ? "EXPIRED"
    : i.status;
export const matches = (s, q) =>
  s.toLowerCase().includes(q.toLowerCase().trim());
