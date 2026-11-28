// Life OS · feedback
// What a signed-in family member tells Life OS about its tickets, and their product ideas.
// Identity as in the activity function: the app's Google access token, verified with Google.
//   GET  /feedback                          -> { me, label, other, admin, house_rules, muted, ideas }
//   POST {not_useful:{title,notes}}         -> logs it; the third from one sender mutes that sender for this person
//   POST {priority:{title,notes,from,to}}   -> logs a priority change (the app itself moves the ticket)
//   POST {send:{title,notes}}               -> puts the ticket in the other parent's Tickets list
//   POST {undo:id}                          -> takes back a not_useful or a send
//   POST {unmute:sender} · {idea:text} · {decide:{id,status,reply}} (admin only)
// A sender on the known list, or one of the family's own addresses, is never muted automatically.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://nick-thandi.github.io", "http://localhost:8765"];
const NAMES: Record<string, string> = { dad: "Nick", mum: "Sam" };
const MUTE_AFTER = 3;
function cors(req: Request) {
  const o = req.headers.get("Origin") || "";
  return { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0], "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" };
}
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(req) } });
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);
const norm = (t: string) => String(t || "").toLowerCase().replace(/[^a-z]/g, "").replace(/list$/, "").replace(/s$/, "");

async function whoIs(req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(token));
  if (!r.ok) return null;
  const j = await r.json();
  if (j.aud !== Deno.env.get("GOOGLE_CLIENT_ID")) return null;
  return String(j.email || "").toLowerCase() || null;
}
async function googleToken(sb: any, accountId: string) {
  const { data: refresh } = await sb.rpc("get_google_token", { p_account_id: accountId });
  const j = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }) })).json();
  if (!j.access_token) throw new Error("Google token: " + (j.error || "failed"));
  return j.access_token as string;
}
// "From email: Name <a@b.c>" or "From Outlook (box): Name <a@b.c>" -> a@b.c ; older tickets without an address -> the name.
function senderOf(notes: string): string {
  const line = String(notes || "").split("\n").find((l) => /^From (email|Outlook)/i.test(l.trim())) || "";
  const addr = line.match(/<([^<>\s]+@[^<>\s]+)>/);
  if (addr) return addr[1].toLowerCase();
  return clean(line.replace(/^From (email|Outlook)[^:]*:\s*/i, ""), 120).toLowerCase();
}
// House rules plus each person's mutes, as the text both mail prompts read.
async function compile(sb: any) {
  const { data: hr } = await sb.from("settings").select("value").eq("key", "house_rules").single();
  const { data: accounts } = await sb.from("accounts").select("id,email");
  const { data: boxes } = await sb.from("ms_accounts").select("email,owner_account_id");
  const { data: muted } = await sb.from("muted_senders").select("account_id,sender");
  const parts = [String(hr?.value || "")];
  for (const a of accounts || []) {
    const mine = (muted || []).filter((m: any) => m.account_id === a.id).map((m: any) => m.sender);
    if (!mine.length) continue;
    const boxesOf = [a.email, ...(boxes || []).filter((b: any) => b.owner_account_id === a.id).map((b: any) => b.email)];
    parts.push(`For the mailboxes ${boxesOf.join(" and ")} only: always ignore email from these senders, which their owner muted: ${mine.join(", ")}.`);
  }
  await sb.from("settings").upsert({ key: "triage_extra_rules", value: parts.filter(Boolean).join(" ") });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  const email = await whoIs(req);
  if (!email) return json(req, { error: "not signed in" }, 401);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: accounts } = await sb.from("accounts").select("id,email,label").eq("active", true);
  const me = (accounts || []).find((a: any) => a.email === email);
  if (!me) return json(req, { error: "not a Life OS account" }, 403);
  const admin = me.label === "dad";
  const otherAcc = (accounts || []).find((a: any) => a.label === (me.label === "dad" ? "mum" : me.label === "mum" ? "dad" : ""));
  const other = otherAcc ? { label: otherAcc.label, name: NAMES[otherAcc.label] || otherAcc.label } : null;

  if (req.method === "GET") {
    const { data: hr } = await sb.from("settings").select("value").eq("key", "house_rules").single();
    const { data: muted } = await sb.from("muted_senders").select("sender,created_at").eq("account_id", me.id).order("created_at");
    let q = sb.from("ideas").select("id,account_id,text,status,reply,created_at").order("created_at", { ascending: false }).limit(40);
    if (!admin) q = q.eq("account_id", me.id);
    const { data: ideas } = await q;
    const label = (id: string) => (accounts || []).find((a: any) => a.id === id)?.label || "";
    return json(req, { me: email, label: me.label, other, admin, house_rules: String(hr?.value || "").split(/(?<=\.)\s+/).filter(Boolean), muted: muted || [], ideas: (ideas || []).map((i: any) => ({ id: i.id, text: i.text, status: i.status, reply: i.reply, created_at: i.created_at, from: NAMES[label(i.account_id)] || label(i.account_id), mine: i.account_id === me.id })) });
  }

  let body: any;
  try { body = await req.json(); } catch { return json(req, { error: "bad request" }, 400); }

  if (body.not_useful) {
    const sender = senderOf(body.not_useful.notes), title = clean(body.not_useful.title, 200);
    const { data: row } = await sb.from("feedback").insert({ account_id: me.id, kind: "not_useful", sender, title }).select("id").single();
    if (!sender) return json(req, { id: row?.id, muted: false, count: 0, sender: "" });
    const { count } = await sb.from("feedback").select("id", { count: "exact", head: true }).eq("account_id", me.id).eq("kind", "not_useful").eq("sender", sender);
    const { data: ks } = await sb.from("settings").select("value").eq("key", "known_senders").single();
    const domains: string[] = (Array.isArray(ks?.value) ? ks!.value : []).flatMap((k: any) => k.domains || []).map((d: string) => String(d).toLowerCase());
    const d = sender.split("@")[1] || "";
    const protectedSender = (accounts || []).some((a: any) => a.email === sender) || (!!d && domains.some((k) => d === k || d.endsWith("." + k)));
    let muted = false;
    if ((count || 0) >= MUTE_AFTER && !protectedSender) {
      await sb.from("muted_senders").upsert({ account_id: me.id, sender }, { onConflict: "account_id,sender", ignoreDuplicates: true });
      await compile(sb); muted = true;
    }
    return json(req, { id: row?.id, muted, count: count || 0, sender, protected: protectedSender });
  }
  if (body.priority) {
    await sb.from("feedback").insert({ account_id: me.id, kind: "priority", sender: senderOf(body.priority.notes), title: clean(body.priority.title, 200), details: { from: clean(body.priority.from, 10), to: clean(body.priority.to, 10) } });
    return json(req, { ok: true });
  }
  if (body.send) {
    if (!otherAcc) return json(req, { error: "nobody to send it to" }, 400);
    const tok = await googleToken(sb, otherAcc.id);
    const h = { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" };
    const lists = await (await fetch("https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100", { headers: h })).json();
    let list = (lists.items || []).find((l: any) => norm(l.title) === "ticket");
    if (!list) list = await (await fetch("https://tasks.googleapis.com/tasks/v1/users/@me/lists", { method: "POST", headers: h, body: JSON.stringify({ title: "Tickets" }) })).json();
    const title = clean(body.send.title, 200);
    const notes = [String(body.send.notes || "").slice(0, 4000), `Sent by ${NAMES[me.label] || me.label}`].filter(Boolean).join("\n");
    const r = await fetch(`https://tasks.googleapis.com/tasks/v1/lists/${list.id}/tasks`, { method: "POST", headers: h, body: JSON.stringify({ title, notes }) });
    const t = await r.json();
    if (!r.ok) return json(req, { error: "could not send it" }, 502);
    const { data: row } = await sb.from("feedback").insert({ account_id: me.id, kind: "send", sender: senderOf(body.send.notes), title, details: { to: otherAcc.id, url: `https://tasks.googleapis.com/tasks/v1/lists/${list.id}/tasks/${t.id}` } }).select("id").single();
    await sb.from("actions").insert({ account_id: otherAcc.id, kind: "ticket_filed", summary: `Sent by ${NAMES[me.label] || me.label}: ${title}`, details: { source: "sent" }, undo: { kind: "task_complete", url: `https://tasks.googleapis.com/tasks/v1/lists/${list.id}/tasks/${t.id}` } });
    return json(req, { id: row?.id, to: other?.name });
  }
  if (body.undo) {
    const { data: f } = await sb.from("feedback").select("*").eq("id", body.undo).eq("account_id", me.id).single();
    if (!f) return json(req, { error: "not found" }, 404);
    if (f.kind === "send" && f.details?.url && f.details?.to) {
      // Nothing is deleted: the copy in the other tray is marked done.
      const tok = await googleToken(sb, f.details.to);
      await fetch(f.details.url, { method: "PATCH", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: JSON.stringify({ status: "completed" }) });
    }
    await sb.from("feedback").delete().eq("id", f.id);
    if (f.kind === "not_useful" && f.sender) {
      const { count } = await sb.from("feedback").select("id", { count: "exact", head: true }).eq("account_id", me.id).eq("kind", "not_useful").eq("sender", f.sender);
      if ((count || 0) < MUTE_AFTER) { await sb.from("muted_senders").delete().eq("account_id", me.id).eq("sender", f.sender); await compile(sb); }
    }
    return json(req, { ok: true });
  }
  if (body.unmute) {
    const sender = clean(body.unmute, 200).toLowerCase();
    await sb.from("muted_senders").delete().eq("account_id", me.id).eq("sender", sender);
    // Start the count again, so one more tap does not mute it straight away.
    await sb.from("feedback").delete().eq("account_id", me.id).eq("kind", "not_useful").eq("sender", sender);
    await compile(sb);
    return json(req, { ok: true });
  }
  if (typeof body.idea === "string") {
    const text = String(body.idea).trim().slice(0, 600);
    if (!text) return json(req, { error: "Write the idea first" }, 400);
    await sb.from("ideas").insert({ account_id: me.id, text });
    return json(req, { ok: true });
  }
  if (body.decide) {
    if (!admin) return json(req, { error: "only Nick can decide ideas" }, 403);
    const status = ["yes", "no", "done", "new"].includes(body.decide.status) ? body.decide.status : null;
    if (!status) return json(req, { error: "bad status" }, 400);
    await sb.from("ideas").update({ status, reply: clean(body.decide.reply, 300), decided_at: new Date().toISOString() }).eq("id", body.decide.id);
    return json(req, { ok: true });
  }
  return json(req, { error: "nothing to do" }, 400);
});
