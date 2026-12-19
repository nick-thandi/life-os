// Chat: the conversation with Life OS, on its own tab. Type it, say it, or add the dates from a photo.
// It reads the calendar, adds and moves entries, changes repeating ones, files tickets, and asks before it acts.
(function () {
  const data = window.LifeOSData, ask = window.LifeOSAsk;
  const el = (id) => document.getElementById(id);
  const $ = { status: el("status"), gate: el("gate"), gateMsg: el("gate-message"), signin: el("signin"), main: el("main"), chat: el("chat"), form: el("ask-form"), input: el("ask-input"), send: el("send"), mic: el("mic"), reset: el("reset"), photo: el("photo"), photoFile: el("photo-file") };
  const IDLE = "Type it, say it, or add a photo";
  const STARTERS = ["What's on this week?", "Dinner with friends, Saturday at 7pm", "Karate moves to 6pm on Wednesdays from next week", "Remind me to book the dentist"];
  let busy = false, note = "";   // note = one line under the conversation: an error, or what to do next

  function bubble(m) {
    const d = document.createElement("div");
    d.className = "msg " + (m.role === "user" ? "me" : "os");
    d.textContent = m.content;
    if (m.did && m.did.length) { const s = document.createElement("span"); s.className = "did"; s.textContent = m.did.join(" · ") + ". Undo under More."; d.appendChild(s); }
    return d;
  }
  function render() {
    const thread = ask.thread();
    $.chat.innerHTML = "";
    $.reset.hidden = !thread.length;
    if (!thread.length) {
      const intro = document.createElement("div");
      intro.className = "state";
      intro.innerHTML = "<h3>Say it how you'd say it</h3><p>Who, what, when, how long. With a day it goes on the calendar; without one it becomes a ticket in your In-tray. You can paste a whole list, or tap the camera to add the dates from a letter or a screenshot of a message. It tells you about clashes and asks before it changes anything.</p>";
      const row = document.createElement("div"); row.className = "starters";
      STARTERS.forEach((t) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = () => { $.input.value = t; $.input.focus(); }; row.appendChild(b); });
      intro.appendChild(row);
      $.chat.appendChild(intro);
    }
    thread.forEach((m) => $.chat.appendChild(bubble(m)));
    if (busy) { const d = document.createElement("div"); d.className = "msg os thinking"; d.textContent = "Working on it… (up to a minute and a half)"; $.chat.appendChild(d); }
    if (note) { const d = document.createElement("div"); d.className = "chat-note"; d.setAttribute("role", "status"); d.textContent = note; $.chat.appendChild(d); }
    window.scrollTo(0, document.body.scrollHeight);
  }
  async function send(text) {
    text = (text === undefined ? $.input.value : text).trim();
    if (!text || busy) return;
    $.input.value = ""; $.input.rows = 2; note = "";
    busy = true; $.send.disabled = true;
    const pending = ask.send(text);   // shows the message at once
    render();
    try { await pending; $.status.textContent = IDLE; }
    catch (e) {
      $.input.value = text;
      if (String(e.message).includes("not signed in") && !data.hasSession()) gate(true);
      else note = "That did not go through (" + String(e.message).slice(0, 80) + "). Nothing was changed. Your message is back in the box: press Send to try again.";
    }
    busy = false; $.send.disabled = false; render();
  }
  function gate(on) { $.gate.hidden = !on; $.main.hidden = on; $.form.hidden = on; }

  $.form.onsubmit = (e) => { e.preventDefault(); send(); };
  $.input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 768px)").matches) { e.preventDefault(); send(); } };
  $.reset.onclick = () => { ask.reset(); note = ""; render(); };
  $.signin.onclick = async () => { try { await data.signIn(); gate(false); render(); } catch (e) { $.gateMsg.textContent = "Sign-in did not complete: " + e.message; } };

  // A photo of a letter or timetable becomes lines in the box, to check and send like anything typed.
  $.photo.onclick = () => $.photoFile.click();
  async function readPhoto(f) {
    $.photo.disabled = true; note = "Reading the photo…"; render();
    try {
      const r = await ask.readPhoto(f);
      if (!r.count) note = "No dates found in that photo. Try a closer photo, or type it.";
      else { $.input.value = ($.input.value.trim() ? $.input.value.trim() + "\n" : "") + r.text; $.input.rows = Math.min(10, r.count + 2); $.input.focus(); note = "Found " + r.count + (r.count === 1 ? " date" : " dates") + ". Check the list, change anything, then Send."; }
    } catch (e) { note = String(e.message || e).includes("not signed in") ? "Sign in first, then share the photo again." : String(e.message || e); }
    $.photo.disabled = false; render();
  }
  $.photoFile.onchange = () => {
    const f = $.photoFile.files && $.photoFile.files[0];
    $.photoFile.value = "";
    if (f) readPhoto(f);
  };

  // Shared to Life OS from another app (Android's Share menu): the service worker left it on this phone for us.
  // A text or WhatsApp message lands in the box to check and send; a screenshot is read like any photo.
  async function takeShared() {
    if (!("caches" in window)) return;
    let text = "", image = null;
    try {
      const box = await caches.open("lifeos-shared"), t = await box.match("shared-text"), i = await box.match("shared-image");
      if (t) text = (await t.text()).trim();
      if (i) image = await i.blob();
      await box.delete("shared-text"); await box.delete("shared-image");
    } catch (e) { return; }
    if (text) {
      text = text.replace(/\n{3,}/g, "\n\n").slice(0, 1500);
      $.input.value = "From a message I was sent. Add this:\n" + text;
      $.input.rows = Math.min(10, text.split("\n").length + 3);
      note = "Shared from another app. Nothing is added until you press Send. Say who it is for if the message does not.";
      render();
    }
    if (image) await readPhoto(image);
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $.mic.hidden = true; $.form.classList.add("no-mic"); }
  else {
    let rec = null;
    $.mic.onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "en-GB"; rec.interimResults = true;
      $.mic.classList.add("listening"); $.status.textContent = "Listening…";
      let finalText = "";
      rec.onresult = (ev) => { let interim = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) { if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript; else interim += ev.results[i][0].transcript; } $.input.value = (finalText + " " + interim).trim(); };
      rec.onerror = (ev) => { $.status.textContent = "Voice: " + ev.error; };
      rec.onend = () => { $.mic.classList.remove("listening"); rec = null; $.status.textContent = $.input.value.trim() ? "Heard it. Check, then press Send." : IDLE; if ($.input.value.trim()) $.input.focus(); };
      rec.start();
    };
  }

  (async function start() {
    $.status.textContent = IDLE;
    if (data.mode() !== "google") { gate(true); $.gateMsg.textContent = "Chat needs the Google sign-in."; $.signin.hidden = true; return; }
    const ok = await data.signInSilently();
    if (!ok && !data.hasSession()) gate(true);
    render();
    // Arriving from "Chat about it" elsewhere: the subject is in the address, put in the box for the person to finish.
    const q = new URLSearchParams(location.search), about = q.get("ask"), say = q.get("say");
    if (about || say) history.replaceState(null, "", location.pathname);
    const line = say || (about ? "About " + about + ": " : "");
    if (line) { $.input.value = line.slice(0, 500); $.input.focus(); $.input.setSelectionRange($.input.value.length, $.input.value.length); note = "Finish the line and press Send. For example: move it to Saturday morning, or what are my options?"; render(); }
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    await takeShared();
    window.addEventListener("lifeos:resume", () => { if (!busy) { render(); takeShared(); } });
  })();
})();
