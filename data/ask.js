// Ask: the conversation with Life OS, and the changes waiting for a yes. Used by the In-tray (the one input box).
(function () {
  const cfg = window.LIFE_OS_CONFIG;
  const KEY = "lifeos.ask.thread";
  let thread = [];
  try { thread = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { thread = []; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(thread.slice(-40))); } catch (e) { /* ignore */ } };
  async function call(method, body, retried) {
    const data = window.LifeOSData, token = data.accessToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(cfg.brainUrl + "/assistant", { method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && !retried) { data.dropToken(); if (await data.signInSilently()) return call(method, body, true); throw new Error("not signed in"); }
    if (!res.ok) throw new Error(j.error || ("Life OS said " + res.status));
    return j;
  }
  window.LifeOSAsk = window.LifeOSAsk || {
    thread: () => thread,
    reset: () => { thread = []; save(); },
    // Sends one message and returns the reply. On failure the message is taken back out of the thread.
    async send(text) {
      thread.push({ role: "user", content: text });
      try {
        const r = await call("POST", { messages: thread.map((m) => ({ role: m.role, content: m.content })) });
        thread.push({ role: "assistant", content: r.reply, did: r.did || [] });
        save();
        return r;
      } catch (e) { thread.pop(); throw e; }
    },
    proposals: () => call("GET"),
    decide: (id, approve) => call("POST", { decide: { id, approve } }),
  };
})();
