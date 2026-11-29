// Notifications: the morning brief, the evening look-ahead and "something needs you", on this device.
// Shows a small banner on Today until they are turned on. Nothing is sent without the person tapping "Turn on".
(function () {
  const cfg = window.LIFE_OS_CONFIG;
  if (!cfg || !cfg.brainUrl || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
  const LATER = "lifeos.push.later";
  const toBytes = (s) => { const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  async function api(method, body) {
    const token = window.LifeOSData && window.LifeOSData.accessToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(cfg.brainUrl + "/push", { method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || ("Life OS said " + res.status));
    return j;
  }
  function banner(reg) {
    const main = document.querySelector("main");
    if (!main || document.querySelector(".push-banner")) return;
    const b = document.createElement("section");
    b.className = "push-banner";
    b.innerHTML = '<div><strong>Get your day sent to this phone</strong><span>A short brief each morning, tomorrow at a glance each evening, and a nudge when something needs you.</span></div><div class="btns"><button type="button" class="on">Turn on</button><button type="button" class="later">Not now</button></div>';
    const text = b.querySelector("span"), on = b.querySelector(".on"), later = b.querySelector(".later");
    later.onclick = () => { try { localStorage.setItem(LATER, String(Date.now())); } catch (e) { /* ignore */ } b.remove(); };
    on.onclick = async () => {
      on.disabled = true;
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { text.textContent = "Notifications are blocked for Life OS in this phone's settings. Allow them there, then come back."; on.remove(); later.textContent = "Close"; return; }
        const info = await api("GET");
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(info.publicKey) });
        await api("POST", { subscribe: sub.toJSON() });
        const t = await api("POST", { test: true });
        const times = info.times ? " Morning brief at " + info.times.morning + ", evening at " + info.times.evening + "." : "";
        b.querySelector("strong").textContent = t.ok ? "Notifications are on" : "Turned on, but the test did not send";
        text.textContent = t.ok ? "A test is on its way." + times : "Tell Nick: the test came back as " + (t.statuses || []).join(", ") + ".";
        on.remove(); later.textContent = "Close";
      } catch (e) { text.textContent = "Could not turn on: " + e.message; on.disabled = false; }
    };
    main.parentNode.insertBefore(b, main); // before the board, which the app redraws
  }
  (async function start() {
    let reg;
    try { reg = await navigator.serviceWorker.register("sw.js"); } catch (e) { return; }
    // Wait for the app's own sign-in, then either refresh this device's subscription or offer to turn it on.
    for (let i = 0; i < 40 && !(window.LifeOSData && window.LifeOSData.accessToken()); i++) await new Promise((r) => setTimeout(r, 750));
    if (!(window.LifeOSData && window.LifeOSData.accessToken())) return;
    const sub = await reg.pushManager.getSubscription().catch(() => null);
    if (Notification.permission === "granted" && sub) { api("POST", { subscribe: sub.toJSON() }).catch(() => {}); return; }
    let later = 0; try { later = Number(localStorage.getItem(LATER) || 0); } catch (e) { /* ignore */ }
    if (Date.now() - later < 3 * 86400000) return;
    banner(reg);
  })();
})();
