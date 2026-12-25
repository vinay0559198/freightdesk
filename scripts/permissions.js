import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
process.loadEnvFile();
const { pool, live, hash } = await import("../lib/core.js");
assert.equal(live(), false);
const origin = process.env.APP_ORIGIN;
const user = randomUUID(),
  token = randomBytes(32).toString("hex");
const q = (
  await pool.query(
    "select i.id,i.version,q.id as qid from inquiries i join quotations q on q.inquiry_id=i.id and q.version=i.version where i.status='PENDING_APPROVAL' limit 1",
  )
).rows[0];
assert.ok(q, "Create a pending sandbox quotation first");
try {
  await pool.query(
    "insert into users(id,name,email,role) values($1,'Permission test',$2,'Sales Employee')",
    [user, user + "@access.example"],
  );
  await pool.query(
    "insert into sessions values($1,$2,now()+interval '60 seconds')",
    [hash(token), user],
  );
  for (const action of [
    "employee",
    "approve",
    "reject",
    "revision",
    "approveRate",
    "config",
  ]) {
    const r = await fetch(origin + "/api/action", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: "fd_session=" + token,
      },
      body: JSON.stringify({ ...q, action }),
    });
    assert.equal(r.status, 403, action);
  }
  console.log(
    "Sales role blocked from approvals, rejections, revisions, rate approval and administration.",
  );
} finally {
  await pool.query("delete from sessions where token=$1 and user_id=$2", [
    hash(token),
    user,
  ]);
  await pool.query("delete from users where id=$1", [user]);
  await pool.end();
}
