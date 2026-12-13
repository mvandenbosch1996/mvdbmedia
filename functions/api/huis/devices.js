// GET /api/huis/devices — lijst ingelogde apparaten. DELETE ?id=<id> — intrekken.
import { guarded, json, err, setCookies } from "../../_huis/lib.js";

export const onRequest = guarded({
  async GET({ env, device }) {
    const list = [];
    let cursor;
    do {
      const page = await env.HUIS_KV.list({ prefix: "device:", cursor });
      const recs = await Promise.all(page.keys.map(async (k) => ({ id: k.name.slice(7), ...(await env.HUIS_KV.get(k.name, "json")) })));
      list.push(...recs.filter((r) => r.createdAt));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    list.sort((a, b) => b.lastActive - a.lastActive);
    return json({ devices: list.map((d) => ({ id: d.id, name: d.name, userAgent: d.userAgent, createdAt: d.createdAt, lastActive: d.lastActive, current: d.id === device.id })) });
  },
  async DELETE({ request, env, device }) {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!/^[a-f0-9]{64}$/.test(id)) return err("Ongeldig id.");
    await env.HUIS_KV.delete(`device:${id}`);
    if (id === device.id) {
      const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
      setCookies(headers, "", 0);
      return new Response('{"ok":true,"loggedOut":true}', { status: 200, headers });
    }
    return json({ ok: true });
  },
});
