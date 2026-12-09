// Today screen. Renders the same data as a phone/laptop page or a TV page.
(function () {
  const cfg = window.LIFE_OS_CONFIG;
  const data = window.LifeOSData;
  const tv = document.body.classList.contains("tv");

  const el = (id) => document.getElementById(id);
  const $ = {
    date: el("date"),
    clock: el("clock"),
    status: el("status"),
    gate: el("gate"),
    gateMsg: el("gate-message"),
    signin: el("signin"),
    signout: el("signout"),
    board: el("board"),
    now: el("now-banner"),
    dayStrip: el("day-strip"),
  };

  let viewDate = startOfDay(new Date());
  let events = [];      // family calendar
  let ownEvents = [];   // signed-in person's own calendar
  let tripEvents = [];  // the following days of an overnight trip (for what to pack)
  let tasks = [];       // calendar tasks (things with a tick), from the daily function
  let moves = {};       // task id -> the action that moved it last, when it can still be put back
  const daily = window.LifeOSDaily;
  const taskFor = (e) => tasks.find((t) => t.event_id && t.event_id === e.id);
  let view = "family"; // single view: every person is a card; tap your own for your day
  let refreshTimer = null;

  // ---------- helpers ----------
  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function fmtTime(d) {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: cfg.timeZone });
  }
  // "10:00–11:00"; a very short block (under 20 min) shows its start only.
  function fmtSpan(e) {
    if (e.allDay) return "All day";
    const mins = (e.end - e.start) / 60000;
    if (mins < 20) return fmtTime(e.start);
    return fmtTime(e.start) + "–" + fmtTime(e.end);
  }
  function fmtDate(d) {
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: cfg.timeZone });
  }
  function fmtShort(d) {
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: cfg.timeZone });
  }
  function titleLower(e) {
    return e.title.trim().toLowerCase();
  }
  function personId(name) {
    const n = name.trim().toLowerCase();
    for (const p of cfg.people) if (p.prefixes.includes(n)) return p.id;
    return null;
  }
  // Splits "Mum and Dad: date night (bring coats)" into who, what and a detail.
  function parse(e) {
    if (e._p) return e._p;
    let t = e.title.trim(), ids = [], routine = false, everyone = false;
    const m = t.match(/^([^:]{1,24}):\s*(.+)$/);
    if (m) {
      const head = m[1].trim();
      if (cfg.routinePrefixes.includes(head.toLowerCase())) { routine = true; t = m[2]; }
      else {
        const parts = head.split(/\s*(?:,|&|\+|\band\b)\s*/i).map(personId);
        if (parts.length && parts.every(Boolean)) { ids = parts; t = m[2]; }
        else if (head.toLowerCase() === "family") { t = m[2]; everyone = true; }
      }
    } else if (cfg.routinePrefixes.some((r) => t.toLowerCase().startsWith(r))) routine = true;
    // A group word first ("Routine: kids' bath" is both children), so that anyone named after it is added too.
    if (!ids.length) {
      const g = Object.keys(cfg.groups || {}).find((k) => new RegExp("^" + k + "\\b", "i").test(t));
      if (g) ids = cfg.groups[g].slice();
    }
    // Others named in the text: "with Dad", "+ Pooks".
    // Anyone else named in the text gets it on their card too: "with Dad", "take Kini to karate", "then Pooks to nursery",
    // "collect the children". A job about someone's things ("Kini's PQA clothes") or a task is the doer's alone.
    if (ids.length && !taskFor(e)) {
      for (const g of Object.keys(cfg.groups || {})) if (new RegExp("\\b" + g + "\\b(?!')", "i").test(t)) for (const id of cfg.groups[g]) if (!ids.includes(id)) ids.push(id);
      for (const p of cfg.people) {
        if (ids.includes(p.id)) continue;
        if (p.prefixes.some((pre) => new RegExp("\\b" + pre + "\\b(?!['\u2019]s)", "i").test(t))) ids.push(p.id);
      }
    }
    if (!ids.length && e.owner) ids = [e.owner];
    // Nobody named at the front. There is no shared card: "Family: ..." goes on every person's card; anything else
    // goes to whoever the text names (and Kini for school things, Pooks for nursery things) plus both parents,
    // so an entry with no owner can never go unseen.
    if (!ids.length) {
      if (everyone) ids = cfg.people.map((p) => p.id);
      else {
        const hints = cfg.cardHints || {};
        ids = cfg.people.filter((p) => p.prefixes.concat(hints[p.id] || []).some((w) => new RegExp("\\b" + w + "(\\b|'s)", "i").test(t))).map((p) => p.id);
        for (const a of cfg.adults || []) if (!ids.includes(a)) ids.push(a);
      }
    }
    let detail = "";
    const d = t.match(/^(.*?)\s*\((.+)\)\s*$/);
    if (d && d[1]) { t = d[1]; detail = d[2]; }
    t = t.charAt(0).toUpperCase() + t.slice(1);
    detail = detail.charAt(0).toUpperCase() + detail.slice(1);
    return (e._p = { ids: ids.length ? ids : ["family"], what: t, detail, routine });
  }
  const peopleFor = (e) => parse(e).ids;
  const isRoutine = (e) => parse(e).routine;
  const nameOf = (id) => (cfg.people.find((p) => p.id === id) || { name: "Family" }).name;
  const avatarOf = (id) => (cfg.people.find((p) => p.id === id) || { avatar: cfg.familyAvatar || "" }).avatar || "";
  function avatars(ids) {
    // An event for the whole family shows everyone's face.
    if (ids.length === 1 && ids[0] === "family") { ids = cfg.people.map((p) => p.id); if (!ids.length) ids = ["family"]; }
    return '<span class="who' + (ids.length > 2 ? " many" : "") + '" aria-label="' + esc(ids.length === cfg.people.length && ids.length > 2 ? "Everyone" : ids.map(nameOf).join(" and ")) + '">' + ids.map((id) => '<span class="av av-' + id + '" title="' + esc(nameOf(id)) + '">' + avatarOf(id) + "</span>").join("") + "</span>";
  }
  // One row, used by every card: time, title, optional supporting line, and who is involved.
  function row(e, now, forId) {
    const p = parse(e), st = state(e, now);
    const task = taskFor(e);
    const sup = [p.detail, e.location, task ? taskMeta(task) : ""].filter(Boolean).join(" · ");
    const showWho = forId === "all" ? true : p.ids.length > 1 || p.ids[0] === "family";
    const li = document.createElement("li");
    li.className = "ev " + st;
    li.innerHTML = '<span class="time">' + fmtSpan(e) + "</span>" +
      '<span class="what"><span class="title">' + esc(p.what) + (st === "now" ? ' <span class="badge">Now</span>' : "") + "</span>" +
      (sup ? '<span class="sup">' + esc(sup) + "</span>" : "") +
      // The briefing saved with a task or a dated entry from email: what it is, what to do, what it costs.
      String(e.description || "").split("\n").filter((l) => /^(What|Do|Cost): \S/.test(l)).map((l) => '<span class="sup brief">' + esc(l).replace(/^(\w+):/, "<b>$1:</b>") + "</span>").join("") +
      // Who is involved sits on its own line under the text, so the words keep the full width.
      (showWho ? avatars(p.ids) : "") + "</span>";
    if (task) {
      li.classList.add("task");
      if (task.status === "done") li.classList.add("ticked");
      if (!tv) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tick" + (task.status === "done" ? " on" : "");
        b.setAttribute("aria-label", (task.status === "done" ? "Mark as not done: " : "Mark as done: ") + p.what);
        b.onclick = (ev) => { ev.stopPropagation(); act(task.status === "done" ? "reopen" : "done", task, b); };
        li.appendChild(b);
      }
    }
    return li;
  }

  // ---------- calendar tasks: tick, chase, move, pin ----------
  function fmtWhen(iso) {
    const d = new Date(iso), now = new Date();
    const day = sameDay(d, now) ? "today" : sameDay(d, new Date(now.getTime() + 86400000)) ? "tomorrow" : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: cfg.timeZone });
    const t = fmtTime(d);
    return t === "23:59" ? day : day + " " + t;
  }
  function taskMeta(t) {
    const bits = [];
    if (t.moves) bits.push(t.moves === 1 ? "Moved once" : t.moves === 2 ? "Moved twice" : "Moved " + t.moves + " times");
    if (t.due) bits.push("Due " + fmtWhen(t.due));
    return bits.join(" · ");
  }
  const WHY = { no_time: "No time left before the deadline", moved_twice: "Moved twice", handed_over: "Could not be done as planned, so it has changed hands", missed: "Deadline passed and not ticked" };
  async function act(kind, t, btn) {
    try {
      if (btn) btn.disabled = true;
      const r = await daily[kind](t.id);
      if (kind === "move") $.status.textContent = r.moved ? "Moved to " + fmtWhen(r.start) : "No free time left. It is pinned at the top for you both.";
      await load();
    } catch (e) {
      $.status.textContent = "Could not save: " + e.message;
      if (btn) btn.disabled = false;
    }
  }
  async function putBack(t, btn) {
    try { btn.disabled = true; await window.LifeOSActivity.undo(moves[t.id]); $.status.textContent = "Put back"; await load(); }
    catch (e) { $.status.textContent = "Could not put it back: " + e.message; btn.disabled = false; }
  }
  function taskButton(label, cls, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = label;
    b.onclick = () => fn(b);
    return b;
  }
  // "Drop" opens a row of reasons; one tap on a reason drops it (the job comes off the calendar) and Life OS learns why.
  const DROP_WHY = ["Already done", "Not needed", "Duplicate"];
  function dropButton(t) {
    return taskButton("Drop", "", (b) => {
      const row = b.parentNode;
      if (!row || row.querySelector(".drop-why")) return;
      const box = document.createElement("div");
      box.className = "drop-why";
      box.innerHTML = '<span class="sup">Why drop it? Tap one and it comes off the calendar.</span>';
      for (const why of DROP_WHY) box.appendChild(taskButton(why, "", async (x) => {
        x.disabled = true;
        try { if (window.LifeOSFeedback) await window.LifeOSFeedback.post({ drop: { title: t.title, notes: "", reason: why, junk: false } }); } catch (e) { /* the reason is a bonus; the drop still happens */ }
        act("drop", t, x);
      }));
      box.appendChild(taskButton("Keep it", "", () => box.remove()));
      row.parentNode.insertBefore(box, row.nextSibling);
    });
  }
  // What "Put it back" does, said on the card so nobody has to guess.
  const backNote = (t) => "Put it back returns it to " + (t.moved_from ? fmtWhen(t.moved_from) : "its old time") + " and forgets this move. If that time has passed it will show as not ticked.";
  function taskCards(now) {
    if (!sameDay(viewDate, now) || !tasks.length) return null;
    // On a parent's phone only that parent's own tasks ask for an action. The TV (family account) shows them all.
    const me = (data.label && data.label()) || "";
    const mine = (t) => (me !== "dad" && me !== "mum") || t.owner === me;
    const open = tasks.filter((t) => t.status === "open" && mine(t));
    const pinned = open.filter((t) => t.pinned);
    const late = open.filter((t) => !t.pinned && t.end && new Date(t.end) < now);
    const moved = open.filter((t) => !t.pinned && t.moved_at && now - new Date(t.moved_at) < 18 * 3600000 && new Date(t.end) >= now);
    if (!pinned.length && !late.length && !moved.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "task-cards";
    const who = (t) => nameOf(t.owner) + ": ";
    for (const t of pinned) {
      const c = document.createElement("section");
      c.className = "task-card urgent";
      c.innerHTML = "<strong>" + esc(WHY[t.reason] || "Needs you") + "</strong><span class='t'>" + esc(who(t) + t.title) + "</span>" +
        "<span class='sup'>" + esc([t.start ? "Now set for " + fmtWhen(t.start) : "Not on the calendar yet", t.due ? "due " + fmtWhen(t.due) : ""].filter(Boolean).join(" · ")) + "</span>";
      if (!tv) {
        const btns = document.createElement("div"); btns.className = "btns";
        btns.appendChild(taskButton("Done", "primary", (b) => act("done", t, b)));
        btns.appendChild(taskButton(t.start ? "Move it" : "Find a time", "", (b) => act("move", t, b)));
        btns.appendChild(dropButton(t));
        if (moves[t.id]) btns.appendChild(taskButton("Put it back", "", (b) => putBack(t, b)));
        btns.appendChild(taskButton("Talk it through", "", () => { location.href = "assistant.html?ask=" + encodeURIComponent(who(t) + t.title + (t.due ? ", due " + fmtWhen(t.due) : "") + ". " + (WHY[t.reason] || "")); }));
        c.appendChild(btns);
        if (moves[t.id]) { const n = document.createElement("span"); n.className = "sup"; n.textContent = backNote(t); c.appendChild(n); }
      }
      wrap.appendChild(c);
    }
    if (late.length) {
      const c = document.createElement("section");
      c.className = "task-card late";
      c.innerHTML = "<strong>Not ticked</strong><span class='sup'>Tick what is done. Anything left moves by itself overnight.</span>";
      for (const t of late) {
        const r = document.createElement("div"); r.className = "line";
        r.innerHTML = "<span class='t'>" + esc(who(t) + t.title) + "</span><span class='sup'>" + esc(["Was " + fmtWhen(t.start), taskMeta(t)].filter(Boolean).join(" · ")) + "</span>";
        if (!tv) {
          const btns = document.createElement("div"); btns.className = "btns";
          btns.appendChild(taskButton("Done", "primary", (b) => act("done", t, b)));
          btns.appendChild(taskButton("Move it", "", (b) => act("move", t, b)));
          btns.appendChild(dropButton(t));
          r.appendChild(btns);
        }
        c.appendChild(r);
      }
      wrap.appendChild(c);
    }
    if (moved.length) {
      const c = document.createElement("section");
      c.className = "task-card moved";
      c.innerHTML = "<strong>Moved</strong>";
      for (const t of moved) {
        const r = document.createElement("div"); r.className = "line";
        r.innerHTML = "<span class='t'>" + esc(who(t) + t.title) + "</span><span class='sup'>" + esc(["Now " + fmtWhen(t.start), t.moved_from ? "was " + fmtWhen(t.moved_from) : "", taskMeta(t)].filter(Boolean).join(" · ")) + "</span>";
        if (!tv && moves[t.id]) { const btns = document.createElement("div"); btns.className = "btns"; btns.appendChild(taskButton("Put it back", "", (b) => putBack(t, b))); r.appendChild(btns); const n = document.createElement("span"); n.className = "sup"; n.textContent = backNote(t); r.appendChild(n); }
        c.appendChild(r);
      }
      wrap.appendChild(c);
    }
    return wrap;
  }
  function state(e, now) {
    if (e.allDay) return "allday";
    if (e.end <= now) return "done";
    // Something that runs for half a day or more (an overnight stay) is background, not "now".
    if (e.start <= now) return e.end - e.start >= 12 * 3600000 ? "ongoing" : "now";
    return "later";
  }

  // ---------- rendering ----------
  const sortEv = (a, b) => (a.allDay === b.allDay ? a.start - b.start : a.allDay ? -1 : 1);
  const meId = () => personId(data.label() || "");
  const expanded = new Set();
  const wide = () => tv || window.matchMedia("(min-width: 768px)").matches;

  // Day notes: calendar entries titled "Helper: ..." or "Menu: ..." are shown as a strip above the cards, not as events.
  const NOTES = [["helper", /^(today'?s\s+)?helper\s*:\s*/i, "Today's helper", "🤝"], ["menu", /^(on\s+the\s+)?(menu|dinner\s+menu)\s*:\s*/i, "On the menu", "🍲"]];
  const noteKind = (e) => NOTES.find((n) => n[1].test(e.title.trim()));
  // Entries that do not apply today are left out: a parent's work entries on a day they are off work, the school
  // day when school is closed, the nursery day when nursery is closed. The calendar itself is not changed.
  const WORK = /\b(work|working|london|desk|commute|rugby|train)\b/i, OFF = /\b(off work|annual leave)\b/i;
  function standsDown(all) {
    const days = all.filter((e) => e.allDay);
    const off = new Set(); let noSchool = false, noNursery = false;
    for (const e of days) {
      if (OFF.test(e.title)) peopleFor(e).forEach((id) => off.add(id));
      if (/^school closed/i.test(e.title.trim())) noSchool = true;
      if (/nursery closed/i.test(e.title)) noNursery = true;
    }
    if (!off.size && !noSchool && !noNursery) return all;
    const isTask = (e) => tasks.some((t) => t.event_id === e.id);
    return all.filter((e) => {
      const ids = peopleFor(e), what = parse(e).what;
      if (OFF.test(e.title) || /closed/i.test(e.title) || isTask(e)) return true;
      if (ids.length === 1 && off.has(ids[0]) && WORK.test(e.title.replace(/^[^:]{1,24}:/, ""))) return false;
      if (noSchool && /^school$/i.test(what)) return false;
      if (noNursery && /^nursery$/i.test(what)) return false;
      // No PE on a day school is closed.
      if (noSchool && /^PE\b/.test(what)) return false;
      // Tags anyone can type in an entry's description on the calendar.
      const note = String(e.description || "");
      if (noSchool && /term[- ]time only/i.test(note)) return false;
      if (off.size && /work(ing)?[- ]days? only/i.test(note)) return false;
      // Kini does not go to Chacha's when school is closed (a pick-up that also covers Pooks stays).
      if (noSchool && /\bchacha/i.test(e.title) && !/\b(pooks|summer|nursery)\b/i.test(e.title)) return false;
      // A child is not "with Nani" or "with Baba" for the day when a parent is at home.
      if (off.size && /^[^:]{1,24}:\s*with\s+(nani|baba|bibi|masi|chacha)\b/i.test(e.title.trim())) return false;
      // Helpers do not come on a day either parent is off work.
      if (off.size && /^[^:]{1,24}\barrives\s*:/i.test(e.title.trim())) return false;
      // A school or nursery run goes only when every place it names is closed.
      if (/\b(drop-off|pick-up|run)\b/i.test(e.title) && !/\barrives\b/i.test(e.title)) {
        const sch = /\bschool\b/i.test(e.title), nur = /\bnursery\b/i.test(e.title);
        if ((sch || nur) && (!sch || noSchool) && (!nur || noNursery)) return false;
      }
      return true;
    });
  }
  // Away mode. A one-off entry that runs overnight (8 hours or more, across midnight), or any entry with "Away" in its
  // description, means the people on it are not at home: their repeating home routines are left out for that stretch,
  // and the ones that travel (spellings, coding, reading) are offered as things that can still be done.
  const isAway = (e) => !e.allDay && !taskFor(e) && ((!e.recurring && e.end - e.start >= 8 * 3600000 && !sameDay(e.start, new Date(e.end.getTime() - 1))) || /(^|\n)\s*away\b/i.test(String(e.description || "")));
  const AWAY_IDEAS = cfg.awayIdeas || [
    [/spelling/i, "Spellings in the car"], [/cod(e|ing)/i, "Take the laptop for coding"], [/reading book/i, "Pack the school reading book"],
    [/karate practice/i, "Karate practice: ten minutes wherever you are"], [/weekly review/i, "Weekly review on the drive home"], [/story/i, "Pack a story book for bedtime"]];
  function awayNow(all) { return all.filter(isAway); }
  function awayFilter(all) {
    const trips = awayNow(all);
    if (!trips.length) return all;
    return all.filter((e) => {
      if (!e.recurring || e.allDay || taskFor(e) || isAway(e)) return true;
      const ids = peopleFor(e);
      return !trips.some((t) => e.start < t.end && e.end > t.start && ids.every((id) => peopleFor(t).includes(id)));
    });
  }
  // What can still be done while away, from the routines that were left out (today's and the rest of the trip's).
  function awayCard() {
    const today = events.concat(ownEvents), trips = awayNow(today);
    if (!trips.length) return null;
    const pool = today.concat(tripEvents), seen = new Set(), ideas = [];
    for (const e of pool) {
      if (!e.recurring || e.allDay) continue;
      const t = trips.find((x) => e.start < x.end && e.end > x.start && peopleFor(e).every((id) => peopleFor(x).includes(id)));
      if (!t) continue;
      const idea = AWAY_IDEAS.find((i) => i[0].test(e.title));
      if (!idea || seen.has(idea[1])) continue;
      seen.add(idea[1]);
      ideas.push({ text: idea[1], day: sameDay(e.start, viewDate) ? "" : fmtShort(e.start), ids: peopleFor(e) });
    }
    const el = document.createElement("section");
    el.className = "card away-card open";
    const last = trips.reduce((a, b) => (b.end > a.end ? b : a));
    el.innerHTML = '<div class="away-head"><span class="icon" aria-hidden="true">🧳</span><span><span class="name">Away: ' + esc(parse(last).what) + '</span><span class="summary">Home routines are left out until ' + esc(fmtShort(last.end) + " " + fmtTime(last.end)) + ".</span></span></div>" +
      (ideas.length ? '<p class="away-label">Can still be done</p><ul>' + ideas.map((i) => '<li class="ev"><span class="time">' + esc(i.day || "Today") + '</span><span class="what"><span class="title">' + esc(i.text) + "</span>" + avatars(i.ids) + "</span></li>").join("") + "</ul>" : "");
    return el;
  }
  function everything() { return awayFilter(standsDown(events.concat(ownEvents).filter((e) => !noteKind(e)))).sort(sortEv); }
  function dayNotes() {
    const out = [];
    for (const n of NOTES) {
      const vals = events.concat(ownEvents).filter((e) => noteKind(e) === n).map((e) => e.title.trim().replace(n[1], "").trim()).filter(Boolean);
      // No calendar entry for the day: fall back to the weekly lists in config.js (0 = Sunday).
      const parentOff = events.concat(ownEvents).some((e) => e.allDay && OFF.test(e.title));
      const fallback = n[0] === "helper" && parentOff ? "" : ((n[0] === "menu" ? cfg.menu : cfg.helpers) || {})[viewDate.getDay()];
      if (vals.length) out.push({ label: n[2], icon: n[3], value: [...new Set(vals)].join(", ") });
      else if (fallback) out.push({ label: n[2], icon: n[3], value: fallback });
    }
    if (!out.length) return null;
    const el = document.createElement("div");
    el.className = "info-strip" + (out.length === 1 ? " one" : "");
    el.innerHTML = out.map((o) => '<div class="tile"><span class="icon" aria-hidden="true">' + o.icon + '</span><span class="txt"><span class="label">' + esc(o.label) + '</span><span class="value">' + esc(o.value.charAt(0).toUpperCase() + o.value.slice(1)) + "</span></span></div>").join("");
    return el;
  }
  function mineOnly() { const me = meId(); return everything().filter((e) => { const ids = peopleFor(e); return ids.includes(me) || ids[0] === "family"; }); }
  function summary(list, now) {
    const cur = list.find((e) => state(e, now) === "now");
    if (cur) return "Now: " + parse(cur).what;
    const next = list.filter((e) => !e.allDay && e.start > now)[0];
    if (next) return "Next " + fmtTime(next.start) + ": " + parse(next).what;
    return list.length ? "All done for today" : "Nothing planned";
  }

  function render() {
    const now = new Date();
    $.date.textContent = fmtDate(viewDate);
    $.clock.textContent = fmtTime(now);
    renderDayStrip();
    renderNowBanner(now);
    renderViewSwitch();
    $.board.innerHTML = "";
    $.board.className = "board view-" + view;
    const tc = taskCards(now);
    if (tc) $.board.appendChild(tc);
    const notes = dayNotes();
    if (notes) $.board.appendChild(notes);
    const away = awayCard();
    if (away) $.board.appendChild(away);

    if (view === "me") {
      const me = meId(), list = mineOnly();
      $.board.appendChild(card({ id: me, name: nameOf(me) + "'s day" }, list, now, true));
      return;
    }
    const groups = { family: [] };
    cfg.people.forEach((p) => (groups[p.id] = []));
    everything().forEach((e) => peopleFor(e).forEach((id) => groups[id].push(e)));
    const me = meId();
    const cards = cfg.people.slice().sort((a, b) => (b.id === me) - (a.id === me));
    if (me && !render.opened) { expanded.add(me); render.opened = true; }
    for (const c of cards) { if (c.id === "family" && !groups.family.length) continue; $.board.appendChild(card(c, groups[c.id], now, wide() || expanded.has(c.id))); }
  }

  function card(c, list, now, open) {
    const el = document.createElement("section");
    el.className = "card person-" + c.id + (open ? " open" : "");
    const left = list.filter((e) => state(e, now) !== "done" && !(e.allDay && !taskFor(e))).length;
    const head = document.createElement(wide() || view === "me" ? "div" : "button");
    head.className = "card-head";
    if (head.tagName === "BUTTON") { head.setAttribute("aria-expanded", String(open)); head.onclick = () => { expanded.has(c.id) ? expanded.delete(c.id) : expanded.add(c.id); render(); }; }
    head.innerHTML = '<span class="av av-lg av-' + c.id + '">' + avatarOf(c.id) + "</span>" +
      '<span class="head-text"><span class="name">' + esc(c.name) + '</span><span class="summary">' + esc(summary(list, now)) + "</span></span>" +
      '<span class="count">' + (list.length ? (left ? left + " to go" : "Done") : "") + "</span>" +
      (head.tagName === "BUTTON" ? '<span class="chev" aria-hidden="true"></span>' : "");
    el.appendChild(head);
    if (open) {
      // All-day entries (PE, work from home, off work, school closed) sit in one highlights row; tasks keep a full row.
      const chips = list.filter((e) => e.allDay && !taskFor(e)), rows = list.filter((e) => !chips.includes(e));
      if (chips.length) el.appendChild(highlights(chips, c.id));
      const ul = document.createElement("ul");
      if (!list.length) ul.innerHTML = '<li class="empty">Nothing planned</li>';
      for (const e of rows) ul.appendChild(row(e, now, c.id));
      if (rows.length || !list.length) el.appendChild(ul);
    }
    return el;
  }

  const openChips = new Set();
  function highlights(chips, cardId) {
    const box = document.createElement("div");
    box.className = "highlights";
    const seen = new Set(), notes = [];
    for (const e of chips) {
      const p = parse(e), full = [p.what, p.detail, e.location].filter(Boolean).join(" · ");
      // The chip carries the short form: "Off work (annual leave)" reads "Off work".
      const short = p.what.replace(/\s*\([^)]*\)\s*/g, " ").trim() || p.what;
      if (seen.has(short.toLowerCase())) continue;
      seen.add(short.toLowerCase());
      const key = cardId + "|" + e.id, more = full !== short;
      const chip = document.createElement(more && !tv ? "button" : "span");
      chip.className = "chip";
      chip.textContent = short;
      if (chip.tagName === "BUTTON") {
        chip.type = "button";
        chip.setAttribute("aria-expanded", String(openChips.has(key)));
        chip.onclick = () => { openChips.has(key) ? openChips.delete(key) : openChips.add(key); render(); };
      }
      box.appendChild(chip);
      if (more && openChips.has(key)) { const d = document.createElement("span"); d.className = "chip-more"; d.textContent = full; notes.push(d); }
    }
    // The full wording of a tapped chip goes under the row, so the chips stay together.
    notes.forEach((d) => box.appendChild(d));
    return box;
  }

  function renderViewSwitch() {
    const el = document.getElementById("view-switch");
    if (!el || tv) return;
    el.hidden = true;
    el.querySelectorAll("button").forEach((b) => { b.className = b.dataset.view === view ? "active" : ""; b.setAttribute("aria-pressed", String(b.dataset.view === view)); });
  }

  function renderNowBanner(now) {
    if (!sameDay(viewDate, now)) {
      $.now.hidden = true;
      return;
    }
    const pool = view === "me" ? mineOnly() : everything();
    const timed = pool.filter((e) => !e.allDay && !isRoutine(e));
    const current = timed.filter((e) => e.start <= now && e.end > now && e.end - e.start < 12 * 3600000);
    const next = timed.filter((e) => e.start > now).sort((a, b) => a.start - b.start)[0];
    let html = "";
    if (current.length) {
      html += '<div class="now"><span class="label">Now</span>' + current.map((e) => esc(e.title) + ' <span class="when">until ' + fmtTime(e.end) + "</span>").join(" · ") + "</div>";
    }
    if (next) {
      const mins = Math.round((next.start - now) / 60000);
      const when = mins < 60 ? "in " + mins + " min" : "at " + fmtTime(next.start);
      html += '<div class="next"><span class="label">Next</span>' + esc(next.title) + " <span class='when'>" + when + "</span></div>";
    }
    $.now.innerHTML = html;
    $.now.hidden = !html;
  }

  function renderDayStrip() {
    if (!$.dayStrip) return;
    const today = startOfDay(new Date());
    $.dayStrip.innerHTML = "";
    for (let i = -1; i <= 5; i++) {
      const d = new Date(today.getTime() + i * 86400000);
      const b = document.createElement("button");
      b.textContent = i === 0 ? "Today" : fmtShort(d);
      b.className = sameDay(d, viewDate) ? "active" : "";
      b.onclick = () => {
        viewDate = d;
        load();
      };
      $.dayStrip.appendChild(b);
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------- loading ----------
  async function load() {
    try {
      $.status.textContent = "Updating…";
      const [fam, own, tk] = await Promise.all([data.eventsForDay(viewDate), data.peopleEventsForDay(viewDate),
        daily && data.mode() === "google" || window.__lifeosTestTasks ? daily.list().then((r) => r.tasks || []).catch(() => tasks) : Promise.resolve([])]);
      events = fam; ownEvents = own; tasks = tk;
      // Away overnight: read the rest of the trip's days too (up to three), so what to pack shows before leaving.
      tripEvents = [];
      const trip = fam.concat(own).filter(isAway).reduce((a, b) => (!a || b.end > a.end ? b : a), null);
      if (trip) { try { for (let i = 1; i <= 3; i++) { const d = new Date(startOfDay(viewDate).getTime() + i * 86400000); if (d >= trip.end) break; tripEvents = tripEvents.concat(await data.eventsForDay(d)); } } catch (e) { tripEvents = []; } }
      // Which of the moved tasks can be put back (the newest move of each that has not been undone).
      if (window.LifeOSActivity && tasks.some((t) => t.status === "open" && t.moves)) {
        try { const acts = (await window.LifeOSActivity.list()).actions || []; moves = {}; for (const a of acts) { const id = a.details && a.details.task_id; if (id && a.can_undo && /^Moved/.test(a.summary) && !moves[id]) moves[id] = a.id; } } catch (e) { moves = {}; }
      } else moves = {};
      events.sort((a, b) => (a.allDay === b.allDay ? a.start - b.start : a.allDay ? -1 : 1));
      $.status.textContent = data.mode() === "demo" ? "Demo data" : "Updated " + fmtTime(new Date());
      showGate(false);
      render();
    } catch (err) {
      if (String(err.message).includes("not signed in") && !data.hasSession()) {
        showGate(true, "Sign in with Google (your own account on your phone, the family account on the TV) to see today.");
      } else {
        $.status.textContent = "Can't reach Life OS right now. Trying again…";
        setTimeout(load, 15000);
      }
    }
  }

  function showGate(on, msg) {
    $.gate.hidden = !on;
    $.board.hidden = on;
    $.now.hidden = on || $.now.hidden;
    if (msg) $.gateMsg.textContent = msg;
    $.signout.hidden = data.mode() === "demo" || on;
  }

  async function start() {
    const sw = document.getElementById("view-switch");
    if (sw) sw.querySelectorAll("button").forEach((b) => (b.onclick = () => { view = b.dataset.view; try { localStorage.setItem("lifeos.view", view); } catch (e) {} render(); }));
    $.signin.onclick = async () => {
      try {
        await data.signIn();
        await load();
      } catch (e) {
        $.gateMsg.textContent = "Sign-in did not complete: " + e.message;
      }
    };
    $.signout.onclick = () => {
      data.signOut();
      showGate(true, "Signed out.");
    };

    if (window.__lifeosSignInError) showGate(true, "Sign-in did not complete: " + window.__lifeosSignInError);
    if (data.mode() === "google") {
      const ok = await data.signInSilently();
      if (!ok && !data.hasSession()) {
        showGate(true, "Sign in with Google (your own account on your phone, the family account on the TV) to see today.");
      }
    }
    await load();

    setInterval(() => {
      $.clock.textContent = fmtTime(new Date());
      render();
    }, 30000);
    // Back on screen after a while (phone woken, app reopened): show today, not the day the page was left on.
    window.addEventListener("lifeos:resume", () => {
      const today = startOfDay(new Date());
      if (!sameDay(today, viewDate) && viewDate < today && !document.body.dataset.pinned) viewDate = today;
      load();
    });
    refreshTimer = setInterval(async () => {
      if (data.mode() === "google" && !data.isSignedIn()) await data.signInSilently();
      load();
    }, cfg.refreshMinutes * 60000);

    // Midnight rollover for screens that stay on.
    setInterval(() => {
      const today = startOfDay(new Date());
      if (!sameDay(today, viewDate) && viewDate < today && !document.body.dataset.pinned) {
        viewDate = today;
        load();
      }
    }, 60000);
  }

  function waitForGoogle() {
    return new Promise((resolve) => {
      const t = setInterval(() => {
        if (window.google && google.accounts && google.accounts.oauth2) {
          clearInterval(t);
          resolve();
        }
      }, 100);
      setTimeout(() => { clearInterval(t); resolve(); }, 8000);
    });
  }

  start();
})();
