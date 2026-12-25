import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
// One layout drives both the HTML print template and the archived vector PDF.
function layout(i) {
  const d = i.details,
    s = d.shipment,
    blocks = [];
  function text(
    x,
    y,
    value,
    size = 11,
    bold = false,
    color = "#142745",
    width = 490,
  ) {
    let line = "";
    for (const w of String(value || "—")
      .replace(/[\r\n]+/g, " ")
      .split(" ")) {
      if (line && (line.length + w.length) * size * 0.55 > width) {
        blocks.push({ x, y, line, size, bold, color });
        line = "";
        y += size + 4;
      }
      line += (line ? " " : "") + w;
    }
    blocks.push({ x, y, line, size, bold, color });
    return y + size + 6;
  }
  function rect(y, h, color) {
    blocks.push({ y, h, color });
  }
  const money = (x) =>
    i.currency +
    "  " +
    x.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  rect(0, 6, "#225cea");
  text(42, 35, d.company, 15, true, "#225cea");
  text(42, 78, "Freight quotation", 25, true);
  text(423, 82, "QT-" + i.num + "  /  v" + i.version, 13, true);
  text(423, 104, "Valid until " + i.valid_until, 10);
  rect(132, 1, "#d2dcea");
  text(42, 156, "PREPARED FOR", 9, true, "#657790");
  text(42, 174, d.customer, 13, true, "#142745", 240);
  text(42, 197, d.recipient, 10);
  text(320, 156, "SERVICE", 9, true, "#657790");
  text(
    320,
    174,
    [s.mode, s.equipment, s.incoterm].filter(Boolean).join("  /  "),
    12,
    true,
  );
  text(320, 197, d.transit ? "Transit: " + d.transit : "", 10);
  let y = text(42, 234, s.origin + "  →  " + s.destination, 17, true);
  y =
    text(
      42,
      y + 3,
      [s.quantity + " × " + s.cargo, s.weight, s.volume, s.departure]
        .filter(Boolean)
        .join("   |   "),
      10,
    ) + 14;
  rect(y, 29, "#edf3ff");
  text(52, y + 8, "CHARGES", 10, true, "#225cea");
  text(429, y + 8, "AMOUNT", 10, true, "#225cea");
  y += 40;
  for (const l of d.lines) {
    text(52, y, l.label);
    text(429, y, money(l.sell));
    y += 27;
  }
  rect(y, 1, "#d2dcea");
  text(52, y + 15, "Total", 14, true);
  text(429, y + 15, money(i.sell), 13, true, "#225cea");
  y += 61;
  for (const [k, v] of [
    ["Scope", d.scope],
    ["Exclusions", d.exclusions],
    ["Payment", d.payment],
    ["Terms", d.terms],
  ]) {
    text(42, y, k, 10, true);
    y = text(140, y, v, 10, false, "#465774", 390) + 5;
  }
  rect(y + 26, 1, "#d2dcea");
  text(
    42,
    y + 42,
    "Please reference QT-" + i.num + " when confirming your booking.",
    10,
    false,
    "#53647b",
  );
  return blocks;
}
export function htmlQuote(i) {
  const escape = (s) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return (
    '<!doctype html><html><meta charset="utf-8"><title>QT-' +
    i.num +
    '</title><body style="margin:auto;width:595px;position:relative;font-family:Arial,sans-serif">' +
    layout(i)
      .map(
        (b) =>
          '<div style="position:absolute;top:' +
          b.y +
          "px;left:" +
          (b.x || 0) +
          "px;" +
          (b.h
            ? "height:" + b.h + "px;width:100%;background:" + b.color
            : "white-space:pre;color:" +
              b.color +
              ";font-weight:" +
              (b.bold ? 700 : 400) +
              ";font-size:" +
              b.size +
              "px") +
          '">' +
          escape(b.line || "") +
          "</div>",
      )
      .join("") +
    "</body></html>"
  );
}
export async function generatePDF(i) {
  const pdf = await PDFDocument.create(),
    normal = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle("QT-" + i.num + " v" + i.version);
  let page = pdf.addPage([595, 842]),
    start = 0;
  for (const b of layout(i)) {
    if (b.y - start > 798) {
      page = pdf.addPage([595, 842]);
      start = b.y - 38;
    }
    const color = rgb(
      ...[1, 3, 5].map((a) => parseInt(b.color.slice(a, a + 2), 16) / 255),
    );
    const y = 842 - b.y + start;
    if (b.h)
      page.drawRectangle({ x: 0, y: y - b.h, width: 595, height: b.h, color });
    else {
      const font = b.bold ? bold : normal;
      const line = b.line
        .replaceAll("→", " to ")
        .replace(/[^\x20-\x7E\u00a0-\u00ff–—’“”€]/g, "?");
      const size = Math.min(
        b.size,
        b.size *
          ((b.x === 429 ? 155 : 555 - b.x) /
            Math.max(1, font.widthOfTextAtSize(line, b.size))),
      );
      page.drawText(line, { x: b.x, y: y - size, size, font, color });
    }
  }
  return Buffer.from(await pdf.save());
}
