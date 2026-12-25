import fs from "node:fs";
import { execFileSync as exec } from "node:child_process";
process.loadEnvFile();
await import("./workflow.js");
const n8n = process.env.N8N_CONTAINER || "n8n-local";
const flow = JSON.parse(
  fs.readFileSync(
    "workflow/AI Freight Quotation Lifecycle Automation.json",
    "utf8",
  ),
);
const docker = (args, opts = {}) =>
  exec("docker", ["exec", "-i", n8n, ...args], { encoding: "utf8", ...opts });
if (docker(["n8n", "list:workflow", "--onlyId"]).split(/\s+/).includes(flow.id))
  throw Error("Already installed. Open the existing workflow in n8n.");
const creds = [
  {
    id: "FreightDeskDemo3",
    name: "FreightDesk · Private bridge",
    type: "httpHeaderAuth",
    data: { name: "X-Freightdesk-Key", value: process.env.ENGINE_KEY },
  },
  {
    id: "FreightDeskDemo2",
    name: "FreightDesk · Queue reader",
    type: "postgres",
    data: {
      host: "host.docker.internal",
      port: 55439,
      database: "freightdesk",
      user: "freightdesk_worker",
      password: process.env.WORKER_PASSWORD,
      ssl: "disable",
      allowUnauthorizedCerts: false,
      sshTunnel: false,
    },
  },
];
for (const [k, v] of [
  ["credentials", creds],
  ["workflow", [flow]],
]) {
  console.log(
    docker(
      [
        "sh",
        "-c",
        'umask 077; f=$(mktemp); trap \'rm -f "$f"\' EXIT; cat >"$f"; n8n import:' +
          k +
          ' --input="$f"',
      ],
      { input: JSON.stringify(v) },
    ),
  );
}
