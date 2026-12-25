import { randomBytes, scryptSync } from "node:crypto";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import pg from "pg";
const secret = () => randomBytes(32).toString("hex");
fs.mkdirSync(".local", { recursive: true, mode: 0o700 });
if (!fs.existsSync(".env")) {
  const db = secret();
  fs.writeFileSync(
    ".env",
    `DB_PASSWORD=${db}
DATABASE_URL=postgres://freightdesk:${db}@127.0.0.1:55439/freightdesk
WORKER_PASSWORD=${secret()}
ENGINE_KEY=${secret()}
N8N_URL=http://localhost:5678
APP_ORIGIN=http://127.0.0.1:4321
N8N_APP_URL=http://host.docker.internal:4321
MAIL_MODE=sandbox
AUTO_ACK=false
MAIL_OWNER=admin@freightdesk.local
MAIL_FROM=quotes@freightdesk.example
AI_PROVIDER=rules
OLLAMA_MODEL=qwen3.5:4b
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4.1-mini
`,
    { mode: 0o600 },
  );
}
process.loadEnvFile();
if (!process.env.EXTERNAL_DB)
  execFileSync("docker", ["compose", "up", "-d", "--wait"], {
    stdio: "inherit",
  });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query(fs.readFileSync("db/schema.sql", "utf8"));
if (!/^[a-f0-9]{64}$/.test(process.env.WORKER_PASSWORD))
  throw Error("Invalid worker password format");
if (
  !(await db.query("select 1 from pg_roles where rolname='freightdesk_worker'"))
    .rowCount
)
  await db.query(
    "create role freightdesk_worker login password '" +
      process.env.WORKER_PASSWORD +
      "'",
  );
await db.query(
  "grant usage on schema public to freightdesk_worker; grant select on dispatch_queue, due_tasks to freightdesk_worker",
);
if (!(await db.query("select 1 from users")).rowCount) {
  const salt = secret(),
    password = randomBytes(16).toString("base64url");
  const email = "admin@freightdesk.local";
  const hash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
  await db.query(
    "insert into users (name,email,role,password) values($1,$2,'Administrator',$3)",
    ["Workspace Admin", email, hash],
  );
  fs.writeFileSync(".local/login.txt", email + "\n" + password + "\n", {
    mode: 0o600,
  });
}
await db.end();
console.log(
  "PostgreSQL ready. Local sign-in details are stored in .local/login.txt",
);
