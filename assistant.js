// Ask: a conversation with Life OS. It reads the calendar, adds entries and files tickets, and asks before adding.
(function () {
  const data = window.LifeOSData, cfg = window.LIFE_OS_CONFIG;
  const el = (id) => document.getElementById(id);
  const $ = { status: el("status"), gate: el("gate"), gateMsg: el("gate-message"), signin: el("signin"), main: el("main"), chat: el("chat"), form: el("ask-form"), input: el("ask-input"), send: el("send"), mic: el("mic"), reset: el("reset") };
  const KEY = "lifeos.ask.thread";
  let thread = [];
  try { thread = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { thread = []; }
  let busy = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(thread.slice(-40))); } catch (e) { /* ignore */ } };
  const STARTERS = ["What's on this week?", "Add my school term dates", "Dinner with friends, Saturday 12 Dec at 7pm", "Remind me to book the dentist"];

  function bubble(m) {
    const d = document.createElement("div");
    d.className = "msg " + (m.role === "user" ? "me" : "os");
    d.textContent = m.content;
    if (m.did && m.did.length) { const s = document.createElement("span"); s.className = "did"; s.textContent = "Added: " + m.did.join(" · ") + ". Undo in Activity."; d.appendChild(s); }
    return d;
  }
  function render() {
    $.chat.innerHTML = "";
    $.reset.hidden = !thread.length;
    if (!thread.length) {
      const intro = document.createElement("div");
      intro.className = "state";
      intro.innerHTML = "<h3>Say it how you'd say it</h3><p>Give the day and time and it goes on the calendar. No day or time and it becomes a ticket. You can paste a whole list. It checks with you before adding anything.</p>";
      const row = document.createElement("div"); row.className = "starters";
      STARTERS.forEach((t) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = () => { $.input.value = t; $.input.focus(); }; row.appendChild(b); });
      intro.appendChild(row);
      $.chat.appendChild(intro);
    }
    thread.forEach((m) => $.chat.appendChild(bubble(m)));
    if (busy) { const d = document.createElement("div"); d.className = "msg os thinking"; d.textContent = "Working on it…"; $.chat.appendChild(d); }
    window.scrollTo(0, document.body.scrollHeight);
  }
  async function call(retried) {
    const token = data.accessToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(cfg.brainUrl + "/assistant", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ messages: thread.map((m) => ({ role: m.role, content: m.content })) }) });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) { data.dropToken(); if (!retried && await data.signInSilently()) return call(true); throw new Error("not signed in"); }
    if (!res.ok) throw new Error(j.error || ("Life OS said " + res.status));
    return j;
  }
  async function send() {
    const text = $.input.value.trim();
    if (!text || busy) return;
    $.input.value = "";
    thread.push({ role: "user", content: text });
    busy = true; $.send.disabled = true; render();
    try { const r = await call(); thread.push({ role: "assistant", content: r.reply, did: r.did || [] }); $.status.textContent = "Tell Life OS in your own words"; }
    catch (e) {
      thread.pop(); $.input.value = text;
      if (String(e.message).includes("not signed in")) gate(true); else $.status.textContent = "Could not send: " + e.message;
    }
    busy = false; $.send.disabled = false; save(); render();
  }
  function gate(on) { $.gate.hidden = !on; $.main.hidden = on; $.form.hidden = on; }

  $.form.onsubmit = (e) => { e.preventDefault(); send(); };
  $.input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 768px)").matches) { e.preventDefault(); send(); } };
  $.reset.onclick = () => { thread = []; save(); render(); };
  $.signin.onclick = async () => { try { await data.signIn(); gate(false); render(); } catch (e) { $.gateMsg.textContent = "Sign-in did not complete: " + e.message; } };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) $.mic.hidden = true;
  else {
    let rec = null;
    $.mic.onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "en-GB"; rec.interimResults = true;
      $.mic.classList.add("listening");
      let finalText = "";
      rec.onresult = (ev) => { let interim = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) { if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript; else interim += ev.results[i][0].transcript; } $.input.value = (finalText + " " + interim).trim(); };
      rec.onerror = (ev) => { $.status.textContent = "Voice: " + ev.error; };
      rec.onend = () => { $.mic.classList.remove("listening"); rec = null; if ($.input.value.trim()) $.input.focus(); };
      rec.start();
    };
  }

  (async function start() {
    if (data.mode() !== "google") { gate(true); $.gateMsg.textContent = "The assistant needs the Google sign-in."; $.signin.hidden = true; return; }
    const ok = await data.signInSilently();
    gate(!ok);
    render();
  })();
})();
