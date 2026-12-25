import fs from "node:fs";
process.loadEnvFile();
const [email, password] = fs
  .readFileSync(".local/login.txt", "utf8")
  .trim()
  .split("\n");
const origin = process.env.APP_ORIGIN;
let cookie = "";
export async function request(path, body, expect = 200) {
  const r = await fetch(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { origin, cookie, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  if (r.status !== expect)
    throw Error(path + " " + r.status + " " + (await r.text()).slice(0, 300));
  if (path.startsWith("pdf/")) return Buffer.from(await r.arrayBuffer());
  return r.json();
}
export const login = () => request("login", { email, password });
export const act = (action, b = {}, status) =>
  request("action", { ...b, action }, status);
export const state = () => request("state");
export const quote = async (id) => {
  const i = (await state()).list.find((i) => i.id === id);
  if (!i) throw Error("Missing inquiry");
  console.log(i.num, i.status, i.version, i.sell);
  return { id: i.id, qid: i.qid, version: i.version };
};
