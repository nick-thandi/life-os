// Life OS · history-scan
// One-off look back over a mailbox for bills, renewals and subscriptions, run from chat with the owner's agreement.
// Reads sender, subject and date only (never bodies), groups by sender, and stores the summary in
// settings under "history_scan:<mailbox>" for review. Nothing is filed, sent, moved or deleted.
// POST { nonce, mailbox, days }   (nonce = one-time value in settings.admin_nonce, consumed on use)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const WORDS = ["renewal", "renews", "renew", "direct debit", "subscription", "membership", "invoice", "your bill", "statement", "policy", "insurance", "premium", "contract", "payment received", "payment confirmation", "price change", "annual"];
type Row = { from: string; address: string; subject: string; date: string };

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (_) { /* skip */ } } }));
  return out.filter(Boolean);
}

Deno.serve(async (req) => {
  let body: any;
  try { body = await req.json(); } catch { return new Response("bad request", { status: 400 }); }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: n } = await sb.from("settings").select("value").eq("key", "admin_nonce").single();
  if (!n || !body.nonce || n.value !== body.nonce) return new Response("forbidden", { status: 403 });
  await sb.from("settings").delete().eq("key", "admin_nonce");
  const mailbox = String(body.mailbox || "").toLowerCase();
  const days = Math.min(Number(body.days || 365), 400);
  const rows: Row[] = [];
  let extra: any = {};

  const { data: g } = await sb.from("accounts").select("id,email").eq("email", mailbox).maybeSingle();
  const { data: m } = await sb.from("ms_accounts").select("id,email,owner_account_id").eq("email", mailbox).maybeSingle();
  if (g) {
    const { data: refresh } = await sb.rpc("get_google_token", { p_account_id: g.id });
    const t = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }) })).json();
    if (!t.access_token) return Response.json({ error: "no Google token" }, { status: 502 });
    const h = { Authorization: `Bearer ${t.access_token}` };
    const q = `newer_than:${days}d -category:promotions -category:social -category:forums (${WORDS.map((w) => w.includes(" ") ? `"${w}"` : w).join(" OR ")})`;
    const ids: string[] = []; let page = "";
    do {
      const r = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=500&q=${encodeURIComponent(q)}${page ? "&pageToken=" + page : ""}`, { headers: h })).json();
      (r.messages || []).forEach((x: any) => ids.push(x.id)); page = r.nextPageToken || "";
    } while (page && ids.length < 1500);
    const got = await pool(ids.slice(0, 1500), 15, async (id) => {
      const msg = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, { headers: h })).json();
      const hd = (k: string) => ((msg.payload?.headers || []).find((x: any) => x.name.toLowerCase() === k) || {}).value || "";
      const f = hd("from"); const a = (f.match(/<([^>]+)>/) || [, f])[1] || "";
      return { from: f.replace(/<[^>]+>/, "").replace(/"/g, "").trim(), address: a.toLowerCase().trim(), subject: hd("subject"), date: new Date(Number(msg.internalDate)).toISOString().slice(0, 10) } as Row;
    });
    rows.push(...got);
  } else if (m) {
    const { data: refresh } = await sb.rpc("get_ms_token", { p_id: m.id });
    const tr = await fetch("https://login.microsoftonline.com/consumers/oauth2/v2.0/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: Deno.env.get("MICROSOFT_CLIENT_ID")!, client_secret: Deno.env.get("MICROSOFT_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token", scope: "offline_access User.Read Mail.Read" }) });
    const tok = await tr.json();
    if (!tr.ok) return Response.json({ error: "Microsoft: " + (tok.error || tr.status) }, { status: 502 });
    if (tok.refresh_token && tok.refresh_token !== refresh) await sb.rpc("store_ms_token", { p_email: m.email, p_owner_account_id: m.owner_account_id, p_token: tok.refresh_token });
    // Subject lines only (bodies of marketing emails all mention "subscription" and "policy"), Inbox only.
    const H = { Authorization: `Bearer ${tok.access_token}` };
    const SUBJ = ["renewal", "renew", "renews", "direct debit", "subscription", "membership", "invoice", "bill", "statement", "policy", "insurance", "premium", "contract", "payment", "annual", "receipt"];
    const inbox: any = await (await fetch("https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=totalItemCount", { headers: H })).json();
    const oldest: any = await (await fetch("https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$select=receivedDateTime&$orderby=receivedDateTime asc&$top=1", { headers: H })).json();
    extra = { inbox_total: inbox.totalItemCount, inbox_oldest: String(oldest.value?.[0]?.receivedDateTime || "").slice(0, 10) };
    // Microsoft's keyword search stops at about 275 results, so filter the Inbox by subject, one word at a time.
    const seenIds = new Set<string>();
    const sinceIso = new Date(Date.now() - days * 86400000).toISOString();
    await pool(SUBJ, 4, async (w) => {
      let url: string | null = `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$select=id,subject,from,receivedDateTime&$top=100&$orderby=${encodeURIComponent("receivedDateTime desc")}&$filter=${encodeURIComponent(`receivedDateTime ge ${sinceIso} and contains(subject,'${w}')`)}`;
      let pages = 0;
      while (url && pages < 6) {
        const r: any = await (await fetch(url, { headers: H })).json();
        if (r.error) { extra.errors = (extra.errors || []).concat(`${w}: ${r.error.code}`); break; }
        for (const x of r.value || []) if (!seenIds.has(x.id)) { seenIds.add(x.id); rows.push({ from: x.from?.emailAddress?.name || "", address: String(x.from?.emailAddress?.address || "").toLowerCase(), subject: x.subject || "", date: String(x.receivedDateTime || "").slice(0, 10) }); }
        url = r["@odata.nextLink"] || null; pages++;
      }
      return true;
    });
  } else return Response.json({ error: "mailbox not connected" }, { status: 404 });

  const by = new Map<string, { name: string; address: string; count: number; first: string; last: string; subjects: string[] }>();
  rows.sort((a, b) => b.date.localeCompare(a.date));
  for (const r of rows) {
    const k = r.address || r.from;
    const e = by.get(k) || { name: r.from, address: r.address, count: 0, first: r.date, last: r.date, subjects: [] };
    e.count++; if (r.date < e.first) e.first = r.date; if (r.date > e.last) e.last = r.date;
    const s = r.subject.replace(/\s+/g, " ").trim().slice(0, 110);
    if (e.subjects.length < 4 && !e.subjects.some((x) => x.slice(13) === s)) e.subjects.push(`${r.date}: ${s}`);
    by.set(k, e);
  }
  const senders = [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
  await sb.from("settings").upsert({ key: `history_scan:${mailbox}`, value: { at: new Date().toISOString(), days, messages: rows.length, ...extra, senders } });
  return Response.json({ mailbox, messages: rows.length, senders: senders.length, ...extra });
});
