// Life OS · admin-tickets
// Lets the Claude chat that maintains Life OS read one person's open tickets and reword them, at Nick's request.
// Guarded by a one-time code: the caller must send the value of settings.admin_nonce, which is used up on the
// first call (the platform's key check also applies). It can only read open tickets and change a title or notes;
// it cannot complete, delete or create anything.
//   POST { nonce, email, list: true }                                  -> { tickets: [{ id, listId, list, title, notes }] }
//   POST { nonce, email, reword: [{ id, listId, title?, notes? }] }    -> { results: [...] }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const LIST_NAMES = ["tickets", "ticket", "mytasks", "intray", "inbox", "entry"];
const norm = (t: string) => String(t || "").toLowerCase().replace(/[^a-z]/g, "").replace(/list$/, "").replace(/(?<!mytask)s$/, "");

Deno.serve(async (req) => {
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ error: "bad request" }, { status: 400 }); }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: n } = await sb.from("settings").select("value").eq("key", "admin_nonce").maybeSingle();
  if (!n?.value || typeof body.nonce !== "string" || body.nonce.length < 24 || body.nonce !== n.value) return Response.json({ error: "forbidden" }, { status: 403 });
  await sb.from("settings").delete().eq("key", "admin_nonce"); // one use
  const { data: acc } = await sb.from("accounts").select("id,email").eq("email", String(body.email || "").toLowerCase()).eq("active", true).maybeSingle();
  if (!acc) return Response.json({ error: "no such account" }, { status: 404 });
  const { data: refresh } = await sb.rpc("get_google_token", { p_account_id: acc.id });
  const tk = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }) })).json();
  if (!tk.access_token) return Response.json({ error: "token" }, { status: 502 });
  const h = { Authorization: `Bearer ${tk.access_token}`, "Content-Type": "application/json" };
  const api = "https://tasks.googleapis.com/tasks/v1";

  if (body.list) {
    const lists = await (await fetch(`${api}/users/@me/lists?maxResults=100`, { headers: h })).json();
    const out: any[] = [];
    for (const l of (lists.items || []).filter((x: any) => LIST_NAMES.includes(norm(x.title)))) {
      const t = await (await fetch(`${api}/lists/${l.id}/tasks?showCompleted=false&showHidden=false&maxResults=100`, { headers: h })).json();
      for (const x of t.items || []) out.push({ id: x.id, listId: l.id, list: l.title, title: x.title, notes: String(x.notes || "").slice(0, 700) });
    }
    return Response.json({ tickets: out });
  }
  if (Array.isArray(body.reword)) {
    const results: any[] = [];
    for (const r of body.reword.slice(0, 80)) {
      const patch: any = {};
      if (typeof r.title === "string" && r.title.trim()) patch.title = r.title.trim().slice(0, 200);
      if (typeof r.notes === "string") patch.notes = r.notes.slice(0, 4000);
      if (!Object.keys(patch).length) { results.push({ id: r.id, ok: false }); continue; }
      const res = await fetch(`${api}/lists/${r.listId}/tasks/${r.id}`, { method: "PATCH", headers: h, body: JSON.stringify(patch) });
      results.push({ id: r.id, ok: res.ok });
    }
    await sb.from("actions").insert({ account_id: acc.id, kind: "noted", summary: `Reworded ${results.filter((x) => x.ok).length} tickets from the Claude chat, at Nick's request`, details: { source: "chat" } });
    return Response.json({ results });
  }
  return Response.json({ error: "nothing to do" }, { status: 400 });
});
