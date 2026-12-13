// Fetch-wrapper voor /api/huis/*. 401 → event "huis:auth" (terug naar login).
async function call(path, opts = {}) {
  const res = await fetch(`/api/huis/${path}`, { credentials: "same-origin", cache: "no-store", ...opts });
  let data = null;
  if ((res.headers.get("Content-Type") || "").includes("json")) data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== "login") document.dispatchEvent(new Event("huis:auth"));
    const e = new Error(data?.error || `Fout ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}
const send = (method, path, body) => call(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  session: () => call("session"),
  login: (wachtwoord, naam) => send("POST", "login", { wachtwoord, naam }),
  logout: () => call("logout", { method: "POST" }),
  config: () => call("config"),
  saveConfig: (cfg) => send("POST", "config", cfg),
  state: () => call("state"),
  action: (deviceId, action, params) => send("POST", "action", { deviceId, action, params }),
  discover: (body) => send("POST", "discover", body),
  devices: () => call("devices"),
  revoke: (id) => call(`devices?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  uploadPlan: (zone, blob) => call(`plan?zone=${encodeURIComponent(zone)}`, { method: "PUT", headers: { "Content-Type": blob.type }, body: blob }),
  deletePlan: (zone) => call(`plan?zone=${encodeURIComponent(zone)}`, { method: "DELETE" }),
};
