import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  one,
  tx,
  pool,
  Issue,
  check,
  hash,
  password,
  email,
  uid,
  equal,
} from "../../../lib/core.js";
import { action, detail, state } from "../../../lib/actions.js";
import { engine, trigger } from "../../../lib/engine.js";
import { htmlQuote } from "../../../lib/document.js";
export const dynamic = "force-dynamic";
const attempts = new Map();
function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
}
async function route(req) {
  const [, , path, id] = req.nextUrl.pathname.split("/");
  const post = req.method === "POST";
  const b = post ? await req.json() : {};
  if (path === "engine" && post) {
    check(
      equal(
        req.headers.get("X-Freightdesk-Key") || "",
        process.env.ENGINE_KEY || "",
      ),
      "Forbidden",
      403,
    );
    return json(await engine(id, b));
  }
  if (post)
    check(
      req.headers.get("origin") === process.env.APP_ORIGIN &&
        req.headers.get("content-type")?.includes("application/json"),
      "Invalid origin. Use the configured app URL.",
      403,
    );
  const token = hash(req.cookies.get("fd_session")?.value || "");
  if (path === "login" && post) {
    const address = email.parse(b.email);
    const recent = (attempts.get(address) || []).filter(
      (t) => Date.now() - t < 600000,
    );
    check(recent.length < 8, "Too many attempts. Try again later.", 429);
    attempts.set(address, [...recent, Date.now()]);
    const u = (
      await pool.query("select * from users where email=$1 and active", [
        address,
      ])
    ).rows[0];
    const key = await password(
      z.string().max(128).parse(b.password),
      u?.password?.split(":")[0],
    );
    check(equal(key, u?.password || ""), "Invalid email or password.", 401);
    attempts.delete(address);
    const session = randomBytes(32).toString("base64url");
    await pool.query(
      "insert into sessions values($1,$2,now()+interval '12 hours')",
      [hash(session), u.id],
    );
    const res = json({ ok: true });
    res.cookies.set("fd_session", session, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.APP_ORIGIN?.startsWith("https:"),
      path: "/",
      maxAge: 43200,
    });
    return res;
  }
  if (path === "logout" && post) {
    await pool.query("delete from sessions where token=$1", [token]);
    const r = json({ ok: true });
    r.cookies.delete("fd_session");
    return r;
  }
  const result = await tx(async (d) => {
    const u = await one(
      d,
      "select u.id,u.name,u.email,u.role from sessions s join users u on u.id=s.user_id where s.token=$1 and s.expires>now() and u.active",
      [token],
    );
    check(u, "Please sign in.", 401);
    if (post && path === "action") return action(d, u, b);
    if (!post && path === "state") return state(d, u);
    if (!post && path === "detail") return detail(d, id);
    if (!post && path === "email")
      return await one(d, "select * from emails where id=$1", [uid.parse(id)]);
    if (!post && path === "html") {
      const q = await one(
        d,
        "select q.*,i.num from quotations q join inquiries i on i.id=q.inquiry_id where q.id=$1",
        [uid.parse(id)],
      );
      check(q, "Missing document", 404);
      return {
        response: new NextResponse(htmlQuote(q), {
          headers: {
            "Content-Type": "text/html;charset=UTF-8",
            "Cache-Control": "private,no-store",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          },
        }),
      };
    }
    if (!post && ["pdf", "attachment"].includes(path)) {
      const pdf = path === "pdf";
      const doc = await one(
        d,
        pdf
          ? "select * from documents where quotation_id=$1"
          : "select * from documents where id=$1 and email_id is not null",
        [uid.parse(id)],
      );
      check(doc, "Document unavailable.", 404);
      return {
        response: new NextResponse(new Uint8Array(doc.data), {
          headers: {
            "Content-Type": pdf
              ? "application/pdf"
              : "application/octet-stream",
            "Content-Disposition":
              (pdf ? "inline" : "attachment") +
              '; filename="' +
              doc.filename.replace(/[^\w.-]/g, "_") +
              '"',
            "Cache-Control": "private,no-store",
          },
        }),
      };
    }
    throw new Issue("Not found", 404);
  });
  if (result?.response) return result.response;
  if (result?.job) {
    await trigger(result.job);
    for (let t = 0; t < 28; t++) {
      const j = (
        await pool.query("select status,inquiry_id from jobs where id=$1", [
          result.job,
        ])
      ).rows[0];
      if (["Done", "Failed", "Unconfirmed"].includes(j.status)) {
        check(j.status === "Done", "Delivery requires review.", 409);
        return json({ id: j.inquiry_id });
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    return json({ queued: true });
  }
  return json(result || {});
}
async function handle(r) {
  try {
    return await route(r);
  } catch (e) {
    if (e instanceof Issue) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return json(
        { error: e.issues[0].path.join(".") + " " + e.issues[0].message },
        400,
      );
    if (e.code === "23505")
      return json({ error: "This record or action already exists." }, 409);
    console.error(
      "FreightDesk API",
      r.nextUrl.pathname,
      e.code || e.name,
      e.message?.slice(0, 160),
    );
    return json({ error: "Operation failed. Check the application log." }, 500);
  }
}
export { handle as GET, handle as POST };
