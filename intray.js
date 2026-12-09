// In-tray screen: capture by typing or voice, list by priority, tick off.
(function () {
  const data = window.LifeOSData;
  const tasks = window.LifeOSTasks;
  const el = (id) => document.getElementById(id);
  const $ = {
    status: el("status"), gate: el("gate"), gateMsg: el("gate-message"), signin: el("signin"),
    form: el("add-form"), input: el("add-input"), mic: el("mic"), send: el("send"),
    list: el("list"), count: el("count"), main: el("main"), waiting: el("waiting"), chat: el("chat"),
  };
  let items = [];
  const fb = window.LifeOSFeedback;
  let other = null;   // the other parent, for "Send to ..."
  let dropping = null; // id of the ticket whose "Why drop it?" box is open
  const DROP_REASONS = [{ label: "Already done" }, { label: "Not needed" }, { label: "Duplicate" }, { label: "Junk from this sender", junk: true }];
  let toast = null;   // { text, undo } shown above the list after an action
  let toastTimer = null;
  function say(text, undo) {
    toast = { text, undo };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast = null; render(); }, 15000);
  }
  const PRI_LABEL = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" };
  async function act(li, fn) {
    li.classList.add("gone");
    try { await fn(); } catch (e) { $.status.textContent = e.message; }
    li.classList.remove("gone");
    render();
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtMin = (m) => (!m ? "" : m % 60 === 0 ? m / 60 + " h" : m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min");

  const SECTIONS = [["urgent", "🔥 Urgent"], ["high", "⚡ High"], ["medium", "📌 Medium"], ["low", "🐢 Low"], ["", "📦 Backlog"]];
  const AREA = Object.assign({ home: "🏠", money: "💷", health: "💪", family: "👨‍👩‍👧‍👦", career: "💼", growth: "🌱", fun: "🎉" }, (window.LIFE_OS_CONFIG || {}).areaEmoji || {});
  const areaLabel = (g) => (AREA[g] ? AREA[g] + " " : "") + cap(g);
  const open = new Set();
  // Which area is showing ("" = all, "none" = tickets with no area) and which priority cards are folded away. Remembered per device.
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } } };
  let area = store.get("lifeos.intray.area", "");
  // Everything is folded when the page opens; what you unfold stays open only for this visit.
  const unfolded = new Set(["urgent"])   /* Urgent starts open; the rest start folded */;
  let chatOpen = false, sentOpen = false;
  let foldTimer = null;
  function chips() {
    const present = (tasks.TAGS || []).filter((g) => items.some((t) => t.tag === g));
    const none = items.filter((t) => !t.tag).length;
    if (area && area !== "none" && !present.includes(area)) area = "";
    if (area === "none" && !none) area = "";
    if (present.length + (none ? 1 : 0) < 2) return null;
    const row = document.createElement("div");
    row.className = "day-strip chips";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Show one area");
    const add = (key, label, n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label + " " + n;
      if (area === key) b.className = "active";
      b.setAttribute("aria-pressed", String(area === key));
      b.onclick = () => { area = key; store.set("lifeos.intray.area", area); render(); };
      row.appendChild(b);
    };
    add("", "All", items.length);
    present.forEach((g) => add(g, areaLabel(g), items.filter((t) => t.tag === g).length));
    if (none) add("none", "📥 No area", none);
    return row;
  }
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  // Notes without the marker line; links become a tappable "Open the email".
  function notesHTML(t) {
    const lines = String(t.notes || "").split("\n").filter((l) => l.trim() && !/^\s*(!|#|~|big\b|blocked:)/i.test(l.trim()));
    // The briefing lines ("What: ...") get a bold label. The email link is for a laptop: on a phone Gmail cannot open one email from a link.
    return lines.map((l) => /^https?:\/\//.test(l.trim()) ? '<a class="desk-link" href="' + esc(l.trim()) + '" target="_blank" rel="noopener">Open the email</a>'
      : esc(l).replace(/^(What|When|Do|Cost):/, "<b>$1:</b>")).join("<br>");
  }
  function render() {
    $.count.textContent = items.length ? items.length + (items.length === 1 ? " ticket" : " tickets") : "";
    $.list.innerHTML = "";
    if (!items.length) {
      const cleared = sessionStorage.getItem("lifeos.intray.hadItems") === "1";
      $.list.innerHTML = cleared
        ? '<div class="state"><h3>All clear</h3><p>Everything in the tray is done or scheduled.</p></div>'
        : '<div class="state"><h3>Nothing in the tray yet</h3><p>Type or say the first thing on your mind: "Call the plumber, Friday, 15 minutes".</p></div>';
      return;
    }
    try { sessionStorage.setItem("lifeos.intray.hadItems", "1"); } catch (e) { /* ignore */ }
    const row = chips();
    if (row) $.list.appendChild(row);
    if (toast) {
      const t = document.createElement("div");
      t.className = "toast"; t.setAttribute("role", "status");
      t.innerHTML = "<span>" + esc(toast.text) + "</span>" + (toast.undo ? '<button type="button">Undo</button>' : "");
      const u = t.querySelector("button"), undo = toast.undo;
      if (u) u.onclick = async () => { u.disabled = true; toast = null; try { await undo(); } catch (e) { $.status.textContent = e.message; } await load(); };
      $.list.appendChild(t);
    }
    const shown = !area ? items : area === "none" ? items.filter((t) => !t.tag) : items.filter((t) => t.tag === area);
    for (const [key, label] of SECTIONS) {
      const group = shown.filter((t) => (t.priority || "") === key);
      if (!group.length) continue;
      const sec = document.createElement("section");
      const isShut = !unfolded.has(key || "backlog");
      sec.className = "card tone-" + (key || "sort") + (isShut ? " shut" : " unfolded");
      sec.innerHTML = '<button type="button" class="card-head sec-toggle" aria-expanded="' + !isShut + '"><span class="head-text"><span class="name">' + label + '</span></span><span class="count">' + group.length + '</span><span class="chev" aria-hidden="true"></span></button>';
      sec.querySelector(".sec-toggle").onclick = () => { const k = key || "backlog"; unfolded.has(k) ? unfolded.delete(k) : unfolded.add(k); render(); };
      const ul = document.createElement("ul");
      for (const t of group) {
        const li = document.createElement("li");
        const meta = [t.tag ? areaLabel(t.tag) : "", t.minutes ? "⏱ " + fmtMin(t.minutes) : "", t.big ? "🏗 Big job" : ""].filter(Boolean).join(" · ");
        const notes = notesHTML(t), isOpen = open.has(t.id);
        li.className = "tk";
        li.innerHTML =
          '<button class="done" aria-label="Mark done: ' + esc(t.title) + '"></button>' +
          '<div class="what" role="button" tabindex="0" aria-expanded="' + isOpen + '"><span class="title">' + esc(t.title) + "</span>" +
          (meta ? '<span class="sup">' + esc(meta) + "</span>" : "") +
          (t.blocked ? '<span class="sup blocked">Blocked: ' + esc(t.blocked) + "</span>" : "") +
          (notes && isOpen ? '<span class="sup notes">' + notes + "</span>" : "") +
          (isOpen && fb ? '<div class="tk-actions"><span class="sup">Priority</span><div class="pri-row">' +
            tasks.PRIORITIES.map((p) => '<button type="button" data-pri="' + p + '"' + (t.priority === p ? ' class="active" aria-pressed="true"' : ' aria-pressed="false"') + ">" + PRI_LABEL[p] + "</button>").join("") +
            '</div><div class="act-row">' + (other ? '<button type="button" class="send">Send to ' + esc(other.name) + "</button>" : "") + '<button type="button" class="nouse">Drop</button></div>' +
            (dropping === t.id ? '<div class="drop-box"><span class="sup">Tap a reason to drop it. Life OS learns from your reason. (Junk: three from one sender mutes that sender for you.)</span><div class="chip-row">' +
              DROP_REASONS.map((r, i) => '<button type="button" class="chip" data-reason="' + i + '" aria-pressed="false">' + r.label + "</button>").join("") +
              '</div><input type="text" class="drop-why" maxlength="200" placeholder="Or say why in a few words" aria-label="Why drop it"><span class="sup drop-hint"></span>' +
              '<div class="act-row"><button type="button" class="drop-go">Drop it</button><button type="button" class="drop-cancel">Keep it</button></div></div>' : "") +
            (/Sender not recognised/.test(t.notes || "") ? '<div class="act-row"><button type="button" class="trust">Trust this sender</button></div><span class="sup trust-note"></span>' : "") + "</div>" : "") + "</div>" +
          '<span class="chev' + (isOpen ? " up" : "") + '" aria-hidden="true"></span>';
        li.querySelectorAll("[data-pri]").forEach((b) => { b.onclick = () => { const to = b.dataset.pri, from = t.priority || ""; if (to === from) return; act(li, async () => {
          const before = t.notes; t.notes = await tasks.setPriority(t, to); t.priority = to;
          fb.post({ priority: { title: t.title, notes: before, from, to } }).catch(() => {});
          say("Moved to " + PRI_LABEL[to] + ".", async () => { if (from) await tasks.setPriority(t, from); });
          items.sort((a, b) => tasks.PRIORITIES.indexOf(a.priority || "zz") - tasks.PRIORITIES.indexOf(b.priority || "zz"));
          items = items.filter((x) => x.priority).concat(items.filter((x) => !x.priority));
        }); }; });
        const trustB = li.querySelector(".trust");
        // Two taps: the first shows exactly which organisation will be trusted, the second does it.
        if (trustB) trustB.onclick = async () => {
          const note = li.querySelector(".trust-note");
          trustB.disabled = true;
          try {
            const r = await fb.post({ trust: { notes: t.notes, confirm: !!trustB.dataset.sure } });
            if (r.needs_confirm) { trustB.dataset.sure = "1"; trustB.textContent = "Yes, trust " + r.domain; note.textContent = "This email came from " + r.sender + ". Trusting " + r.domain + " means its future emails are read in full, can go straight on the calendar and carry no warning. Check the spelling of the name before you confirm."; }
            else { say("Trusted " + r.domain + ". Its next emails are treated like any known sender. Remove it under More.", async () => { await fb.post({ untrust: r.domain }); }); render(); return; }
          } catch (e) { note.textContent = e.message; }
          trustB.disabled = false;
        };
        const sendB = li.querySelector(".send"), noB = li.querySelector(".nouse");
        if (sendB) sendB.onclick = () => act(li, async () => {
          const r = await fb.post({ send: { title: t.title, notes: t.notes } });
          await tasks.complete(t.id, t.listId); items = items.filter((x) => x.id !== t.id);
          say("Sent to " + (r.to || other.name) + "'s in-tray.", async () => { await fb.post({ undo: r.id }); await tasks.reopen(t.id, t.listId); });
        });
        // Drop: asks why first. The reason is kept and read by Life OS when it sorts similar mail later.
        if (noB) noB.onclick = () => { dropping = dropping === t.id ? null : t.id; render(); };
        const box = li.querySelector(".drop-box");
        if (box) {
          const why = box.querySelector(".drop-why"), hint = box.querySelector(".drop-hint");
          let junk = false;
          box.querySelectorAll(".chip").forEach((c) => { c.onclick = () => {
            const r = DROP_REASONS[+c.dataset.reason], on = c.getAttribute("aria-pressed") !== "true";
            box.querySelectorAll(".chip").forEach((x) => { x.setAttribute("aria-pressed", "false"); x.classList.remove("active"); });
            if (on) { c.setAttribute("aria-pressed", "true"); c.classList.add("active"); }
            why.value = on ? r.label : ""; junk = on && !!r.junk;
            // One tap on a reason drops it. (Typing your own reason uses the "Drop it" button.)
            if (on) box.querySelector(".drop-go").click();
          }; });
          why.oninput = () => { if (!DROP_REASONS.some((r) => r.label === why.value)) { box.querySelectorAll(".chip").forEach((x) => { x.setAttribute("aria-pressed", "false"); x.classList.remove("active"); }); junk = false; hint.textContent = ""; } };
          box.querySelector(".drop-cancel").onclick = () => { dropping = null; render(); };
          box.querySelector(".drop-go").onclick = () => act(li, async () => {
            const r = await fb.post({ drop: { title: t.title, notes: t.notes, reason: why.value.trim(), junk } });
            await tasks.complete(t.id, t.listId); items = items.filter((x) => x.id !== t.id); dropping = null;
            const msg = r.muted ? "Dropped. That's " + r.count + " junk drops from " + r.sender + ", so it's now muted for you."
              : (r.protected && r.count >= 3) ? "Dropped. " + r.sender + " is on the known list, so Life OS won't mute it on its own."
              : "Dropped.";
            say(msg, async () => { await fb.post({ undo: r.id }); await tasks.reopen(t.id, t.listId); });
          });
        }
        li.querySelector(".done").onclick = async () => {
          li.classList.add("gone");
          try { await tasks.complete(t.id, t.listId); items = items.filter((x) => x.id !== t.id); render(); }
          catch (e) { li.classList.remove("gone"); $.status.textContent = e.message; }
        };
        { const w = li.querySelector(".what"); const tog = (ev) => { if (ev.target.tagName === "A" || ev.target.closest(".tk-actions")) return; open.has(t.id) ? open.delete(t.id) : open.add(t.id); render(); }; w.onclick = tog; w.onkeydown = (ev) => { if (ev.key === "Enter") tog(ev); }; }
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      $.list.appendChild(sec);
    }
  }

  async function load() {
    try {
      $.status.textContent = "Updating…";
      items = await tasks.list();
      if (fb && other === null) fb.get().then((f) => { other = f.other || false; render(); }).catch(() => { other = false; });
      $.status.textContent = ((await data.who()) || "This account");
      gate(false);
      render();
    } catch (e) {
      if (String(e.message).includes("not signed in") && !data.hasSession()) gate(true, "Sign in with your own Google account (or the family account on the TV) to see your in-tray.");
      else { $.status.textContent = "Can't reach Life OS right now. Trying again…"; setTimeout(load, 15000); }
    }
  }

  function gate(on, msg) {
    $.gate.hidden = !on;
    $.main.hidden = on;
    if (msg) $.gateMsg.textContent = msg;
  }

  // ---- the one input: a conversation with Life OS ----
  const ask = window.LifeOSAsk, activity = window.LifeOSActivity;
  let busy = false;
  function renderChat() {
    if (!$.chat || !ask) return;
    const thread = ask.thread();
    $.chat.innerHTML = "";
    if (!thread.length && !busy) return;
    const head = document.createElement("div");
    head.className = "chat-head";
    head.innerHTML = "<button type='button' class='chat-toggle' aria-expanded='" + chatOpen + "'><strong>Chat with Life OS</strong><span class='count'>" + thread.length + "</span><span class='chev' aria-hidden='true'></span></button>" + (chatOpen ? "<button type='button' class='again'>Start again</button>" : "");
    head.querySelector(".chat-toggle").onclick = () => { chatOpen = !chatOpen; renderChat(); };
    if (chatOpen) head.querySelector(".again").onclick = () => { ask.reset(); renderChat(); };
    $.chat.appendChild(head);
    $.chat.classList.toggle("shut", !chatOpen);
    if (!chatOpen) return;
    thread.slice(-8).forEach((m) => {
      const d = document.createElement("div");
      d.className = "msg " + (m.role === "user" ? "me" : "os");
      d.textContent = m.content;
      if (m.did && m.did.length) { const x = document.createElement("span"); x.className = "did"; x.textContent = m.did.join(" · ") + ". Undo under More."; d.appendChild(x); }
      $.chat.appendChild(d);
    });
    if (busy) { const d = document.createElement("div"); d.className = "msg os thinking"; d.textContent = "Working on it…"; $.chat.appendChild(d); }
    $.chat.lastChild.scrollIntoView({ block: "end" });
  }
  async function sendToLifeOS(text) {
    text = (text === undefined ? $.input.value : text).trim();
    if (!text || busy || !ask) return;
    $.input.value = ""; $.input.rows = 2;
    busy = true; if ($.send) $.send.disabled = true;
    // Show the message at once, with "Working on it".
    const pending = ask.send(text);
    chatOpen = true; // you need to see the answer
    renderChat();
    let finished = [];
    try { const r = await pending; $.status.textContent = "Done"; finished = ((r && r.did) || []).filter((d) => /^(Calendar|Ticket|Moved|Changed)/.test(d)); }
    catch (e) {
      $.input.value = text;
      if (String(e.message).includes("not signed in")) gate(true, "Sign in with your own Google account to use Life OS."); else { $.status.textContent = "Could not send: " + e.message; say("That did not go through (" + String(e.message).slice(0, 80) + "). Nothing was changed. Your message is back in the box: try Send again, or make it shorter."); render(); }
    }
    busy = false; if ($.send) $.send.disabled = false;
    renderChat();
    load(); loadWaiting();
    // Settled (something was added or moved): leave the confirmation on screen for a moment, then fold the chat
    // away and keep a one-line confirmation above the list. Still mid-conversation (a question, a clash, or
    // something sent for approval): the chat stays open.
    clearTimeout(foldTimer);
    if (finished.length) foldTimer = setTimeout(() => {
      if (busy || $.input.value.trim()) return;
      chatOpen = false; renderChat();
      say(finished.map((d) => d.replace(/^Calendar: /, "Added to the calendar: ").replace(/^Ticket: /, "Added to your In-tray: ")).join(" · "));
      render();
    }, 6000);
  }
  // Talking something through happens on the Chat tab.
  const talk = (about) => { location.href = "assistant.html?ask=" + encodeURIComponent(String(about).slice(0, 300)); };

  // ---- Waiting for you: changes that need a yes, and things Life OS could not place ----
  function waitRow(title, lines, buttons, link) {
    const li = document.createElement("li");
    li.className = "tk act wait";
    li.innerHTML = '<div class="what"><span class="title">' + esc(title) + "</span>" + lines.filter(Boolean).map((l) => '<span class="sup">' + esc(l).replace(/^([A-Z][A-Za-z ]{1,18}):/, "<b>$1:</b>") + "</span>").join("") +
      (link ? '<span class="sup desk-link"><a href="' + esc(link) + '" target="_blank" rel="noopener">Open the email</a></span>' : "") + '</div><div class="btns"></div>';
    buttons.forEach(([label, fn, cls]) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = label; if (cls) b.className = cls;
      b.onclick = async () => { b.disabled = true; try { await fn(); await loadWaiting(); } catch (e) { $.status.textContent = e.message; b.disabled = false; } };
      li.querySelector(".btns").appendChild(b);
    });
    return li;
  }
  const NAME = { dad: "Dad", mum: "Mum" };
  const TZ = (window.LIFE_OS_CONFIG || {}).timeZone || "Europe/London";
  // "all day Wed 9 Dec" or "Thu 10 Dec, 16:00 to 17:00", from a calendar entry's start and end.
  function whenText(start, end) {
    const day = (dt) => dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
    const time = (dt) => dt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
    if (start.date) {
      const a = new Date(start.date + "T12:00:00Z"), b = end && end.date ? new Date(new Date(end.date + "T12:00:00Z").getTime() - 86400000) : a;
      return "all day " + day(a) + (b > a ? " to " + day(b) : "");
    }
    const a = new Date(start.dateTime), b = end && end.dateTime ? new Date(end.dateTime) : null;
    return day(a) + ", " + time(a) + (b ? " to " + time(b) : "");
  }
  async function loadWaiting() {
    if (!$.waiting) return;
    const [p, a] = await Promise.all([ask ? ask.proposals().catch(() => ({ proposals: [] })) : { proposals: [] }, activity ? activity.list().catch(() => ({ actions: [] })) : { actions: [] }]);
    const flagged = (a.actions || []).filter((x) => !x.undone_at && (x.kind === "suggested" || x.kind === "flagged"));
    $.waiting.innerHTML = "";
    if (!p.proposals.length && !flagged.length) return;
    // Mine to decide, and ones I have already said yes to that are waiting for the other parent.
    const toDecide = p.proposals.filter((x) => x.can_decide), sent = p.proposals.filter((x) => !x.can_decide);
    const others = (x) => (x.needs || []).filter((l) => x.approvals[l] !== true).map((l) => NAME[l] || l).join(" and ");
    const mineCount = toDecide.length + flagged.length;
    if (sent.length) {
      // Already approved by you, waiting for the other parent: folded away, nothing for you to do.
      const s2 = document.createElement("section");
      s2.className = "card tone-sort" + (sentOpen ? " unfolded" : " shut");
      s2.innerHTML = '<button type="button" class="card-head sec-toggle" aria-expanded="' + sentOpen + '"><span class="head-text"><span class="name">Waiting for ' + esc(others(sent[0]) || "a yes") + '</span></span><span class="count">' + sent.length + '</span><span class="chev" aria-hidden="true"></span></button>';
      s2.querySelector(".sec-toggle").onclick = () => { sentOpen = !sentOpen; loadWaiting(); };
      const u2 = document.createElement("ul");
      sent.forEach((x) => u2.appendChild(waitRow(x.summary, [(x.approvals[p.me] === true ? "You approved. " : "") + "Waiting for " + (others(x) || "a yes") + "."], [])));
      s2.appendChild(u2);
      $.waiting.appendChild(s2);
    }
    if (!mineCount) return;
    const sec = document.createElement("section");
    sec.className = "card tone-high";
    sec.innerHTML = '<div class="card-head"><span class="head-text"><span class="name">Waiting for you</span></span><span class="count">' + mineCount + "</span></div>";
    const ul = document.createElement("ul");
    toDecide.forEach((x) => {
      // Short on purpose: the cost line is the trade-off. Only a cut to time together is spelled out as well.
      const together = (x.facts || []).filter((f) => /time together/i.test(f)).map((f) => "Time together: " + f.replace(/^(Cuts|Moves your time together)/, (m) => m === "Cuts" ? "cuts" : "moves").replace(" from your time together", "").replace(/ Your rule is.*$/, ""));
      const lines = [x.why ? "Why: " + x.why : "", x.cost ? "Cost: " + x.cost : ""].concat(together, ["Needs: " + (x.needs || []).map((l) => NAME[l] || l).join(" and ")]);
      const btns = [["Approve", () => ask.decide(x.id, true), "approve"], ["Reject", () => ask.decide(x.id, false)], ["Talk it through", () => talk(x.summary + " (" + (x.facts || []).join(" ") + ")")]];
      ul.appendChild(waitRow(x.summary, lines, btns));
    });
    flagged.forEach((x) => {
      const d = x.details || {}, body = d.body || null;
      const title = String((body && body.summary) || x.summary).replace(/^(Needs you|Would [^:]+):\s*/i, "");
      // Say exactly what each button does: where it goes, on which day, at what time.
      const lines = [];
      if (body && body.start) {
        const cal = d.event && d.event.calendar === "own" ? "your own calendar" : "the family calendar";
        // A briefing saved with the entry (What / When / Do / Cost), when the full email was read.
        String(body.description || "").split("\n").filter((l) => /^(What|When|Do|Cost): /.test(l)).forEach((l) => lines.push(l));
        if (!lines.some((l) => /^When: /.test(l))) lines.push("When: " + whenText(body.start, body.end));
        if (d.reason) lines.push("Why: " + d.reason);
        lines.push("If added: goes on " + cal + ", " + whenText(body.start, body.end) + ". Undo under More");
      } else {
        if (d.reason) lines.push("Why: " + d.reason);
        lines.push("Status: Life OS could not place this. Nothing happens until you choose");
      }
      // Enough to recognise or find the email without opening it: who sent it and its subject.
      const dl = body ? String(body.description || "").split("\n") : [];
      const fl = dl.find((l) => /^From email:/.test(l));
      if (fl) { const nm = fl.replace(/^From email:\s*/, "").replace(/\s*<[^>]*>\s*$/, "").replace(/^"|"$/g, "").trim(); const subj = dl[dl.indexOf(fl) + 1]; lines.push("From: " + nm + (subj && !/^https?:/.test(subj) ? ", \u201c" + subj + "\u201d" : "")); }
      const link = body && (String(body.description || "").match(/https:\/\/mail\.google\.com\/\S+/) || [])[0];
      const btns = [];
      if (x.can_approve) btns.push(["Add to calendar", () => activity.approve(x.id), "approve"]);
      if (x.can_dismiss) btns.push([x.can_approve ? "No thanks" : "Dismiss", () => activity.dismiss(x.id)]);
      btns.push(["Talk it through", () => talk(title + (body && body.start ? " (suggested for " + whenText(body.start, body.end) + ")" : ""))]);
      ul.appendChild(waitRow(title, lines, btns, link));
    });
    sec.appendChild(ul);
    $.waiting.insertBefore(sec, $.waiting.firstChild);
  }

  // ---- photo: a letter or timetable becomes lines in the box, to check and send like anything typed ----
  const photoBtn = el("photo"), photoFile = el("photo-file");
  if (photoBtn && photoFile && ask.readPhoto) {
    photoBtn.onclick = () => photoFile.click();
    photoFile.onchange = async () => {
      const f = photoFile.files && photoFile.files[0];
      photoFile.value = "";
      if (!f) return;
      photoBtn.disabled = true;
      say("Reading the photo…"); render();
      try {
        const r = await ask.readPhoto(f);
        if (!r.count) say("No dates found in that photo. Try a closer photo, or type it.");
        else {
          $.input.value = ($.input.value.trim() ? $.input.value.trim() + "\n" : "") + r.text;
          $.input.rows = Math.min(10, r.count + 2);
          $.input.focus();
          say("Found " + r.count + (r.count === 1 ? " date" : " dates") + ". Check the list, change anything, then Send.");
        }
      } catch (e) { say(String(e.message || e)); }
      photoBtn.disabled = false;
      render();
    };
  } else if (photoBtn) photoBtn.hidden = true;

  // ---- voice ----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    $.mic.hidden = true;
    $.form.classList.add("no-mic");
  } else {
    let rec = null;
    $.mic.onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = "en-GB";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      $.mic.classList.add("listening");
      $.status.textContent = "Listening… say it how you would say it.";
      let finalText = "";
      rec.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
          else interim += ev.results[i][0].transcript;
        }
        $.input.value = (finalText + " " + interim).trim();
      };
      rec.onerror = (ev) => { $.status.textContent = "Voice: " + ev.error; };
      rec.onend = () => {
        $.mic.classList.remove("listening");
        rec = null;
        if ($.input.value.trim()) { $.status.textContent = "Heard it. Check, then press Send."; $.input.focus(); }
        else $.status.textContent = "Nothing heard.";
      };
      rec.start();
    };
  }

  // ---- wiring ----
  $.form.onsubmit = (e) => { e.preventDefault(); sendToLifeOS(); };
  $.input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 768px)").matches) { e.preventDefault(); sendToLifeOS(); } };
  $.signin.onclick = async () => { try { await data.signIn(); await load(); } catch (e) { $.gateMsg.textContent = "Sign-in did not complete: " + e.message; } };

  (async function start() {
    if (data.mode() !== "google") { gate(true, "The in-tray needs the Google sign-in; demo mode has no in-tray."); $.signin.hidden = true; return; }
    const ok = await data.signInSilently();
    if (!ok && !data.hasSession()) gate(true, "Sign in with your own Google account (or the family account on the TV) to see your in-tray.");
    await load();
    renderChat();
    loadWaiting();
    // Arriving from "Talk it through" on Today: the subject is in the address.
    const about = new URLSearchParams(location.search).get("ask");
    if (about) { talk(about); return; }
    setInterval(() => { load(); loadWaiting(); }, 5 * 60000);
    window.addEventListener("lifeos:resume", () => { load(); loadWaiting(); });
  })();
})();
