// Feedback data layer: what you tell Life OS about its tickets, and your ideas for it.
// Same identity check as Activity: the server verifies the app's Google sign-in before doing anything.
(function () {
  const cfg = window.LIFE_OS_CONFIG;
  async function call(method, body, retried) {
    const token = window.LifeOSData.accessToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(cfg.brainUrl + "/feedback", {
      method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body || {}),
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) {
      window.LifeOSData.dropToken();
      if (!retried && await window.LifeOSData.signInSilently()) return call(method, body, true);
      throw new Error("not signed in");
    }
    if (!res.ok) throw new Error(j.error || ("Life OS said " + res.status));
    return j;
  }
  window.LifeOSFeedback = { get: () => call("GET"), post: (body) => call("POST", body) };
})();
