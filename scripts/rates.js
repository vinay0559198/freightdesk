process.loadEnvFile();
const { pool, day } = await import("../lib/core.js");
export const routes = [
  ["Shanghai", "Rotterdam", "Ocean", "40HC", "Maersk", 2620, 280, "26–30 days"],
  ["Mumbai", "Dubai", "Air", "", "Emirates SkyCargo", 1380, 120, "2–3 days"],
  [
    "Hamburg",
    "New York",
    "Ocean",
    "20GP",
    "Hapag-Lloyd",
    3350,
    200,
    "14–18 days",
  ],
  ["Los Angeles", "Chicago", "Road", "FTL", "BlueLine", 1740, 130, "4–5 days"],
  [
    "Singapore",
    "Sydney",
    "Ocean",
    "40HC",
    "Ocean Network Express",
    2200,
    190,
    "12–15 days",
  ],
  ["Frankfurt", "London", "Air", "", "Lufthansa Cargo", 1280, 180, "1–2 days"],
  ["Dubai", "Mumbai", "Ocean", "20GP", "MSC", 1550, 90, "6–8 days"],
  [
    "Shenzhen",
    "Los Angeles",
    "Ocean",
    "40HC",
    "COSCO",
    3750,
    320,
    "17–22 days",
  ],
  [
    "Chennai",
    "Singapore",
    "Air",
    "",
    "Singapore Airlines",
    1180,
    140,
    "1–2 days",
  ],
  ["Paris", "Berlin", "Road", "FTL", "EuroTransit", 980, 60, "2–3 days"],
];
if (!(await pool.query("select 1 from freight_rates")).rowCount)
  for (const r of routes)
    await pool.query(
      `insert into freight_rates(origin,destination,mode,equipment,source,base,extra,transit,currency,starts,expires,approved_by,sample) values($1,$2,$3,$4,$5,$6,$7,$8,'USD',$9,$10,(select id from users limit 1),true)`,
      [...r, day(-90), day(65)],
    );
if (process.argv[1]?.endsWith("rates.js")) await pool.end();
