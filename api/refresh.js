// POST /api/refresh — the «Оновити дані» button. Signed-in users only (middleware + check here).
// Pulls the last 14 days for every hub (full history for new ones) and saves the data.

import { currentUser } from "../lib/session.js";
import { runRefresh } from "../lib/refresh.js";
import { takeLock, releaseLock, readDataText } from "../lib/store.js";

const COOLDOWN_MIN = 10;

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request) {
  const user = await currentUser(request);
  if (!user) return json({ error: "signed_out" }, 401);
  if (!process.env.GBP_TOKEN_JSON) return json({ error: "У Vercel не задано GBP_TOKEN_JSON" }, 500);

  // Google data changes once a day: a second click within a few minutes has nothing to fetch
  try {
    const cur = JSON.parse((await readDataText()).text);
    const fin = cur.last_pull && Date.parse(cur.last_pull.finished_at);
    if (fin && Date.now() - fin < COOLDOWN_MIN * 60000 && cur.last_pull.status === "ok")
      return json({ ok: true, skipped: true, generated_at: cur.generated_at, message: `Дані оновлено менше ${COOLDOWN_MIN} хв тому` });
  } catch { /* no data yet: go on */ }

  let lock;
  try { lock = await takeLock(user.email || "button"); }
  catch (e) { return json({ error: `Сховище даних (Vercel Blob) не підключено: ${e.message}` }, 500); }
  if (!lock.ok) return json({ error: "Оновлення вже йде, зачекайте хвилину", running: true, since: lock.lock.started_at }, 409);
  try {
    return json(await runRefresh({ days: 14 }));
  } catch (e) {
    return json({ error: e.message }, 500);
  } finally {
    await releaseLock();
  }
}
