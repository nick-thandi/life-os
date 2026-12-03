// Calendar tasks: the one-off things Life OS put on the calendar, each with a tick.
// Talks to the daily function with the app's own Google sign-in; the server checks the account.
(function () {
  const cfg = window.LIFE_OS_CONFIG;
  async function call(method, body, retried) {
    const token = window.LifeOSData.accessToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(cfg.brainUrl + "/daily", {
      method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body || {}),
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && !retried) {
      window.LifeOSData.dropToken();
      if (await window.LifeOSData.signInSilently()) return call(method, body, true);
      throw new Error("not signed in");
    }
    if (!res.ok) throw new Error(j.error || ("Life OS said " + res.status));
    return j;
  }
  window.LifeOSDaily = window.LifeOSDaily || {
    list: () => call("GET"),
    done: (id) => call("POST", { done: id }),
    reopen: (id) => call("POST", { reopen: id }),
    drop: (id) => call("POST", { drop: id }),
    move: (id) => call("POST", { move: id }),
  };
})();
