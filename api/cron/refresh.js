// GET /api/cron/refresh — the daily refresh, called by Vercel Cron (vercel.json "crons").
// Not behind the Microsoft sign-in (middleware skips /api/cron/); Vercel sends
// "Authorization: Bearer $CRON_SECRET" and anything else is refused.

import { runRefresh } from "../../lib/refresh.js";
import { takeLock, releaseLock } from "../../lib/store.js";


const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  const lock = await takeLock("cron");
  if (!lock.ok) return json({ skipped: true, reason: "a refresh is already running", since: lock.lock.started_at });
  try {
    const r = await runRefresh({ days: 14, log: m => console.log(m) });
    console.log(`refresh: ${r.done}/${r.hubs} hubs, ${r.requests} requests, ${r.seconds}s, new: ${r.added.join(", ") || "none"}, failures: ${r.failures.length}`);
    if (r.failures.length) console.log(r.failures.join("\n"));
    return json(r);
  } catch (e) {
    console.error(e);
    return json({ error: e.message }, 500);
  } finally {
    await releaseLock();
  }
}
