// Activity screen: everything the brain did, newest first, with Undo and Approve.
(function () {
  const data = window.LifeOSData, act = window.LifeOSActivity;
  const el = (id) => document.getElementById(id);
  const $ = { status: el("status"), gate: el("gate"), gateMsg: el("gate-message"), signin: el("signin"), main: el("main"), list: el("list"), mode: el("mode") };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KIND = { ticket_filed: "Filed a ticket", event_created: "Added to calendar", suggested: "Suggestion", flagged: "Needs you", noted: "Skipped", undone: "Undone" };
  const nice = (text) => String(text).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:[+-]\d{2}:\d{2}|Z)?/g, (m) => { const d = new Date(m); return isNaN(d) ? m : d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: window.LIFE_OS_CONFIG.timeZone }); });
  const fmt = (iso) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: window.LIFE_OS_CONFIG.timeZone });

  const C = window.LIFE_OS_CONFIG;
  const av = (label) => { const p = (C.people || []).find((x) => x.id === label); return '<span class="av av-' + (p ? p.id : "family") + '">' + (p ? p.avatar : C.familyAvatar || "") + "</span>"; };
  // "From email: Pay Octopus (!high #money ~15m)" -> title + plain-words detail
  function tidy(a) {
    let t = nice(a.summary).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => new Date(Date.UTC(+y, +mo - 1, +d, 12)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })).replace(/^(Filed|From email|Added from chat|Needs you|Skipped|Would file ticket|Would file from email|Would add to \w+ calendar|Approved by [^:]+|Undone by [^:]+|Dismissed by [^:]+):\s*/i, "");
    const m = t.match(/\s*\(([!#~][^)]*)\)\s*$/);
    let meta = "";
    if (m) { t = t.slice(0, m.index); meta = m[1].replace(/!(\w+)/, "$1 priority").replace(/#(\w+)/, "$1").replace(/~(\d+)m/, "$1 min").replace(/~(\d+)h/, "$1 h").split(/\s+(?=\w+ priority|[a-z]+$|\d)/).join(" · "); }
    t = t.replace(/^Would add check on /i, "Reminder on ");
    return { title: t.charAt(0).toUpperCase() + t.slice(1), meta };
  }
  function item(a) {
    const li = document.createElement("li"), x = tidy(a);
    li.className = "tk act" + (a.undone_at ? " done" : "");
    const why = a.details && a.details.reason ? a.details.reason : "";
    li.innerHTML = av(a.account) +
      '<div class="what"><span class="title">' + esc(x.title) + "</span>" +
      '<span class="sup">' + esc([KIND[a.kind] || a.kind, fmt(a.created_at)].join(" · ")) + "</span>" +
      (why ? '<span class="sup">' + esc(why) + "</span>" : "") + "</div>" +
      '<div class="btns">' + (a.can_approve ? '<button class="approve">Approve</button>' : "") + (a.can_dismiss ? '<button class="dismiss">' + (a.can_approve ? "Reject" : "Dismiss") + "</button>" : "") + (a.can_undo ? '<button class="undo">' + "Undo" + "</button>" : "") + "</div>";
    const b1 = li.querySelector(".undo"), b2 = li.querySelector(".approve");
    if (b1) b1.onclick = async () => { b1.disabled = true; try { await act.undo(a.id); await load(); } catch (e) { $.status.textContent = e.message; b1.disabled = false; } };
    const b3 = li.querySelector(".dismiss");
    if (b3) b3.onclick = async () => { b3.disabled = true; try { await act.dismiss(a.id); await load(); } catch (e) { $.status.textContent = e.message; b3.disabled = false; } };
    if (b2) b2.onclick = async () => { b2.disabled = true; try { await act.approve(a.id); await load(); } catch (e) { $.status.textContent = e.message; b2.disabled = false; } };
    return li;
  }
  let showAll = false;
  // Long, rarely needed cards start folded on a phone and open on a wider screen; a tap flips one for this visit.
  const PHONE = window.matchMedia("(max-width: 719px)"), foldState = {};
  function foldable(sec, key, count) {
    const open = key in foldState ? foldState[key] : !PHONE.matches;
    const old = sec.querySelector(".card-head"), name = old.querySelector(".name").textContent;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "card-head sec-toggle"; btn.setAttribute("aria-expanded", String(open));
    btn.innerHTML = '<span class="head-text"><span class="name">' + esc(name) + '</span></span><span class="count">' + (count == null ? "" : count) + '</span><span class="chev" aria-hidden="true"></span>';
    btn.onclick = () => { foldState[key] = !sec.classList.contains("unfolded"); sec.classList.toggle("unfolded", foldState[key]); sec.classList.toggle("shut", !foldState[key]); btn.setAttribute("aria-expanded", String(foldState[key])); };
    old.replaceWith(btn);
    sec.classList.add(open ? "unfolded" : "shut");
    return sec;
  }
  function section(title, tone, list) {
    const sec = document.createElement("section");
    sec.className = "card tone-" + tone;
    sec.innerHTML = '<div class="card-head"><span class="head-text"><span class="name">' + title + '</span></span><span class="count">' + list.length + "</span></div>";
    const ul = document.createElement("ul");
    list.forEach((a) => ul.appendChild(item(a)));
    sec.appendChild(ul);
    return sec;
  }
  function render(res) {
    KIND.ticket_filed = "Ticket filed"; KIND.event_created = "Added to the calendar"; KIND.suggested = "Suggestion"; KIND.flagged = "Could not tell what this is"; KIND.noted = "Note"; KIND.undone = "Undone"; KIND.dismissed = "Rejected by you";
    $.mode.textContent = "";
    $.list.innerHTML = "";
    const banner = document.createElement("p");
    banner.className = "note";
    banner.textContent = res.brain_enabled ? ({ suggest: "The brain is only watching. It changes nothing.", suggest_then_act: "Life OS files tickets itself. Calendar changes wait for your approval.", full: "Dated things go straight on the calendar; undated ones become tickets. Changes to routines or your time together wait for approval in the In-tray." }[res.autonomy] || "") : "The brain is switched off.";
    $.list.appendChild(banner);
    const waiting = res.actions.filter((a) => !a.undone_at && (a.kind === "suggested" || a.kind === "flagged"));
    const history = res.actions.filter((a) => !waiting.includes(a) && (a.kind !== "noted" || a.can_undo || /^Moved/.test(a.summary)));
    if (!waiting.length && !history.length) { const d = document.createElement("div"); d.className = "state"; d.innerHTML = "<h3>Nothing yet</h3><p>When the brain files a ticket or suggests a calendar change, it shows here with an undo.</p>"; $.list.appendChild(d); return; }
    if (waiting.length) { const n = document.createElement("p"); n.className = "note"; n.innerHTML = waiting.length + ' waiting for you. <a href="intray.html">Open the In-tray</a>'; $.list.appendChild(n); }
    if (history.length) {
      const sec = section("Done by Life OS", "sort", showAll ? history : history.slice(0, 5));
      sec.querySelector(".count").textContent = history.length;
      if (history.length > 5) {
        const more = document.createElement("button");
        more.type = "button"; more.className = "more";
        more.textContent = showAll ? "Show the latest 5" : "Show all " + history.length;
        more.onclick = () => { showAll = !showAll; load(); };
        sec.appendChild(more);
      }
      sec.classList.add("history");
      foldable(sec, "history", history.length);
      $.list.appendChild(sec);
    }
  }
  // ---- feedback: ideas, rules and muted senders ----
  const fb = window.LifeOSFeedback;
  const IDEA = { new: "Waiting for Nick", yes: "Nick said yes", no: "Nick said no", done: "Done" };
  function card(title, tone) {
    const sec = document.createElement("section");
    sec.className = "card" + (tone ? " tone-" + tone : " tone-family");
    sec.innerHTML = '<div class="card-head"><span class="head-text"><span class="name">' + title + "</span></span></div>";
    const ul = document.createElement("ul"); sec.appendChild(ul);
    return { sec, ul };
  }
  function line(title, sup, buttons) {
    const li = document.createElement("li"); li.className = "tk act fbrow";
    li.innerHTML = '<div class="what"><span class="title">' + esc(title) + "</span>" + (sup ? '<span class="sup">' + esc(sup) + "</span>" : "") + '</div><div class="btns"></div>';
    (buttons || []).forEach(([label, fn, cls]) => { const b = document.createElement("button"); b.textContent = label; if (cls) b.className = cls; b.onclick = async () => { b.disabled = true; try { await fn(); await load(); } catch (e) { $.status.textContent = e.message; b.disabled = false; } }; li.querySelector(".btns").appendChild(b); });
    return li;
  }
  async function renderFeedback() {
    if (!fb) return;
    let f; try { f = await fb.get(); } catch (e) { return; }
    document.querySelectorAll(".fb").forEach((n) => n.remove());
    const ideas = card("Suggest an improvement", "mum"); ideas.sec.classList.add("fb");
    const form = document.createElement("li"); form.className = "ideabox";
    form.innerHTML = '<label class="sup" for="idea">' + (f.admin ? "Ideas from the family land here for you to decide." : "Goes to Nick to decide. Nothing changes until he does.") + '</label><textarea id="idea" rows="2" maxlength="600" placeholder="Let me snooze a ticket until payday"></textarea><span class="sup err" id="idea-err"></span><button type="button" class="approve">Send idea</button>';
    form.querySelector("button").onclick = async () => { const ta = form.querySelector("textarea"), err = form.querySelector("#idea-err"); if (!ta.value.trim()) { err.textContent = "Write the idea first."; return; } try { await fb.post({ idea: ta.value }); await load(); } catch (e) { err.textContent = e.message; } };
    form.querySelector("textarea").oninput = () => { form.querySelector("#idea-err").textContent = ""; };
    ideas.ul.appendChild(form);
    f.ideas.forEach((i) => {
      const open = i.status === "new" || i.status === "yes";
      const btns = !f.admin ? [] : i.status === "new" ? [["Yes", () => fb.post({ decide: { id: i.id, status: "yes" } }), "approve"], ["No", () => fb.post({ decide: { id: i.id, status: "no" } })]] : i.status === "yes" ? [["Mark done", () => fb.post({ decide: { id: i.id, status: "done" } })]] : [];
      const li = line(i.text, [f.admin ? "From " + i.from : "", fmt(i.created_at), IDEA[i.status] || i.status].filter(Boolean).join(" · "), btns);
      if (!open) li.classList.add("done");
      ideas.ul.appendChild(li);
    });
    const hist = $.list.querySelector(".history");
    if (hist) $.list.insertBefore(ideas.sec, hist); else $.list.appendChild(ideas.sec);
    const rules = card("Rules Life OS follows", ""); rules.sec.classList.add("fb");
    f.house_rules.forEach((r) => rules.ul.appendChild(line(r, "House rule")));
    if (!f.house_rules.length) rules.ul.appendChild(line("No rules yet", ""));
    foldable(rules.sec, "rules", f.house_rules.length);
    $.list.appendChild(rules.sec);
    try {
      const token = data.accessToken();
      const pj = await (await fetch(window.LIFE_OS_CONFIG.brainUrl + "/push", { headers: { Authorization: "Bearer " + token } })).json();
      const n = card("Notifications", "sort"); n.sec.classList.add("fb");
      n.ul.appendChild(line(pj.devices ? "On for " + pj.devices + (pj.devices === 1 ? " device" : " devices") : "Not on for you yet", pj.devices ? (pj.times ? "Morning brief " + pj.times.morning + ", evening " + pj.times.evening + ". Urgent things as they happen." : "") : "Open Today on your phone and tap Turn on."));
      $.list.appendChild(n.sec);
    } catch (e) { /* notifications are optional */ }
    if ((f.trusted || []).length) {
      const tr = card("Trusted senders", "sort"); tr.sec.classList.add("fb");
      f.trusted.forEach((x) => tr.ul.appendChild(line(x.domain, "Added by " + x.by + " on " + fmt(x.at) + ". Its emails are treated like any known sender.", [["Remove", () => fb.post({ untrust: x.domain })]])));
      $.list.appendChild(tr.sec);
    }
    if ((f.drops || []).length) {
      const dc = card("Dropped, and why", "sort"); dc.sec.classList.add("fb");
      f.drops.forEach((x) => dc.ul.appendChild(line(x.title, (x.reason || "No reason given") + " · " + fmt(x.at))));
      foldable(dc.sec, "drops", f.drops.length);
      $.list.appendChild(dc.sec);
    }
    if (f.muted.length) {
      const m = card("Muted senders", "sort"); m.sec.classList.add("fb");
      f.muted.forEach((x) => m.ul.appendChild(line(x.sender, "Muted after 3 dropped as junk. Only for you.", [["Unmute", () => fb.post({ unmute: x.sender })]])));
      $.list.appendChild(m.sec);
    }
  }
  function gate(on, msg) { $.gate.hidden = !on; $.main.hidden = on; if (msg) $.gateMsg.textContent = msg; }
  async function load() {
    try { $.status.textContent = "Updating…"; const res = await act.list(); $.status.textContent = res.me; gate(false); render(res); await renderFeedback(); }
    catch (e) {
      // Signed in on this phone but could not reach Life OS (asleep, no signal): keep the page, try again shortly.
      if (String(e.message).includes("not signed in") && !data.hasSession()) gate(true, "Sign in with your own Google account to see what Life OS did.");
      else { $.status.textContent = "Can't reach Life OS right now. Trying again…"; setTimeout(load, 15000); }
    }
  }
  $.signin.onclick = async () => { try { await data.signIn(); await load(); } catch (e) { $.gateMsg.textContent = "Sign-in did not complete: " + e.message; } };
  (async function start() {
    if (data.mode() !== "google") { gate(true, "Activity needs the Google sign-in."); $.signin.hidden = true; return; }
    const ok = await data.signInSilently();
    if (!ok && !data.hasSession()) gate(true, "Sign in with your own Google account to see what Life OS did.");
    await load();
    setInterval(load, 2 * 60000);
    window.addEventListener("lifeos:resume", load);
  })();
  // The guide lives in Google Drive; its address is kept in config.js so it can change without anyone hunting for it.
  (function () { const a = document.getElementById("guide-link"), u = (window.LIFE_OS_CONFIG || {}).guideUrl; if (a && u) { a.href = u; a.hidden = false; } })();
})();
