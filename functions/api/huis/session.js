// GET /api/huis/session — 200 als ingelogd, anders 401.
import { guarded, json } from "../../_huis/lib.js";

export const onRequest = guarded({
  GET: ({ device }) => json({ ok: true, device: { id: device.id, name: device.name } }),
});
