// The daily refresh, run on Vercel (cron once a day + the «Оновити дані» button).
// Reads the current data, finds new GBP profiles, pulls the last N days for every hub
// (full history for a hub with none yet) and writes the data back. Works directly on the
// data.json layout described in data_io.py, so the dashboard code doesn't change.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import { Google } from "./gbp.js";
import { readDataText, writeData } from "./store.js";

const DAY = 86400000;
const REPORTING_LAG_DAYS = 2;
const iso = t => new Date(t).toISOString().slice(0, 10);
const ms = s => Date.parse(s + "T00:00:00Z");
const addDays = (s, n) => iso(ms(s) + n * DAY);
const diffDays = (a, b) => Math.round((ms(b) - ms(a)) / DAY);

async function loadConfig() {
  return YAML.parse(await readFile(join(process.cwd(), "locations.yaml"), "utf8"));
}

function months(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push([y, m]); if (++m > 12) { m = 1; y++; } }
  return out;
}

// "FREITTY Cross-Dock Greenwood" + IN -> "Greenwood, IN"  (same rule as pull_gbp.py)
function hubName(title, addr, taken) {
  let city = (title || "").replace(/^\s*freitty\b[\s\-·|]*(cross[\s-]?dock)?[\s\-·|]*/i, "").trim();
  city = city || (addr.locality || "").trim() || "New hub";
  const st = (addr.administrativeArea || "").trim();
  let name = st && !city.endsWith(st) ? `${city}, ${st}` : city;
  for (let k = 2, base = name; taken.has(name.toLowerCase()); k++) name = `${base} (${k})`;
  return name;
}

async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}

export async function runRefresh({ days = 14, deadlineMs = 240000, log = () => {}, read = readDataText, write = writeData } = {}) {
  const t0 = Date.now();
  const started = new Date().toISOString();
  const cfg = await loadConfig();
  const g = new Google(process.env.GBP_TOKEN_JSON);
  const { text } = await read();
  const D = JSON.parse(text);
  const failures = [];
  const added = [];

  // ---- locations: data.json is the list; locations.yaml adds ClickUp facts and hand-added hubs ----
  const byId = new Map(D.locations.map(l => [String(l.id), l]));
  const skip = new Set(["location_id", "account_id"]);
  for (const c of cfg.manual_locations || []) {
    const id = String(c.location_id);
    let l = byId.get(id);
    if (!l) { l = { id, name: c.name }; D.locations.push(l); byId.set(id, l); }
    for (const [k, v] of Object.entries(c)) if (!skip.has(k)) l[k] = v;
    if (c.account_id) l.account_id = String(c.account_id);
  }

  // ---- new GBP profiles: every account this login can see ----
  if (cfg.auto_discover !== false) {
    try {
      const ignore = new Set((cfg.ignore_locations || []).map(String));
      const taken = new Set(D.locations.map(l => l.name.toLowerCase()));
      let accounts = [];
      try { accounts = (await g.accounts()).map(a => a.name); } catch (e) { log(`accounts list failed: ${e.message}`); }
      for (const l of D.locations) if (l.account_id) accounts.push(`accounts/${l.account_id}`);
      for (const acc of [...new Set(accounts)]) {
        for (const loc of await g.locations(acc)) {
          const id = (loc.name || "").split("/").pop();
          if (!id || byId.has(id) || ignore.has(id)) continue;
          if ((loc.openInfo || {}).status === "CLOSED_PERMANENTLY") continue;
          const a = loc.storefrontAddress || {}, meta = loc.metadata || {}, ll = loc.latlng || {};
          const name = hubName(loc.title, a, taken); taken.add(name.toLowerCase());
          const tail = [a.administrativeArea, a.postalCode].filter(Boolean).join(" ");
          const l = {
            id, name, address: [(a.addressLines || []).join(", "), a.locality, tail].filter(Boolean).join(", "),
            maps_url: meta.mapsUri || "", review_url: meta.newReviewUri || "",
            ...(ll.latitude != null ? { lat: ll.latitude, lng: ll.longitude } : {}),
            auto_added: iso(Date.now()), account_id: acc.split("/").pop(),
          };
          D.locations.push(l); byId.set(id, l); added.push(name);
          log(`new hub: ${name} (${id})`);
        }
      }
    } catch (e) { failures.push(`new-location check: ${e.message}`); }
  }

  // ---- date window ----
  const metrics = cfg.metrics || D.metrics;
  const end = addDays(iso(Date.now()), -REPORTING_LAG_DAYS);
  const recentFrom = addDays(end, -(days - 1));
  const fullFrom = addDays(end, -((cfg.initial_backfill_days || 540) - 1));
  if (diffDays(D.end, end) > 0) {             // grow every array to the new end
    const grow = diffDays(D.end, end);
    for (const per of Object.values(D.daily)) for (const m of Object.keys(per)) per[m].push(...Array(grow).fill(null));
    D.end = end;
  }
  if (diffDays(fullFrom, D.start) > 0 && D.locations.some(l => !hasData(D, l.id))) {   // rare: a new hub older than the data
    const grow = diffDays(fullFrom, D.start);
    for (const per of Object.values(D.daily)) for (const m of Object.keys(per)) per[m].unshift(...Array(grow).fill(null));
    D.start = fullFrom;
  }
  for (const m of metrics) if (!D.metrics.includes(m)) D.metrics.push(m);
  const n = diffDays(D.start, D.end) + 1;

  // ---- per hub ----
  const idx = new Map(D.locations.map((l, i) => [String(l.id), i]));
  const kwRows = D.keywords.rows;
  const posts = D.posts || (D.posts = { cols: ["post_id", "loc", "create_time", "update_time", "state", "topic_type", "summary", "cta_type", "cta_url", "media_format", "media_count", "event_title", "event_start", "event_end", "search_url"], rows: [] });
  const revs = D.reviews || (D.reviews = { cols: ["review_id", "loc", "create_time", "update_time", "stars", "comment", "reviewer", "reply", "reply_time"], summary: {}, rows: [] });
  D.profiles = D.profiles || {};
  const pCols = posts.cols, rCols = revs.cols;
  let done = 0;

  await pool(D.locations, 4, async l => {
    const id = String(l.id), li = idx.get(id), name = l.name;
    if (Date.now() - t0 > deadlineMs) { failures.push(`${name}: not reached before the time limit`); return; }
    const fresh = !hasData(D, id);
    const from = fresh ? fullFrom : recentFrom;
    // daily metrics
    try {
      const rows = await g.daily(id, metrics, from, end);
      const per = D.daily[id] || (D.daily[id] = {});
      for (const m of D.metrics) if (!per[m]) per[m] = Array(n).fill(null);
      for (const [d, m, v] of rows) { const k = diffDays(D.start, d); if (k >= 0 && k < n && per[m]) per[m][k] = v; }
    } catch (e) { failures.push(`${name} daily: ${e.message}`); }
    // search keywords, month by month
    for (const [y, m] of months(from, end)) {
      try {
        const rows = await g.keywords(id, y, m);
        for (let k = kwRows.length - 1; k >= 0; k--) { const r = kwRows[k]; if (r[0] === y && r[1] === m && r[2] === li) kwRows.splice(k, 1); }
        for (const [yy, mm, kw, v, thr] of rows) kwRows.push([yy, mm, li, kw, v, thr]);
      } catch (e) { failures.push(`${name} keywords ${y}-${m}: ${e.message}`); }
    }
    const acc = l.account_id;
    if (acc) {
      try {
        const list = await g.posts(acc, id);
        posts.rows = posts.rows.filter(r => r[1] !== li);
        for (const p of list) posts.rows.push(pCols.map(c => (c === "loc" ? li : p[c])));
      } catch (e) { failures.push(`${name} posts: ${e.message}`); }
      try {
        const { reviews, avg, total } = await g.reviews(acc, id);
        revs.rows = revs.rows.filter(r => r[1] !== li);
        for (const x of reviews) revs.rows.push(rCols.map(c => (c === "loc" ? li : x[c])));
        revs.summary[String(li)] = [avg, total];
      } catch (e) { failures.push(`${name} reviews: ${e.message}`); }
    }
    try { D.profiles[String(li)] = await g.profile(acc, id); }
    catch (e) { failures.push(`${name} profile: ${e.message}`); }
    done++;
  });

  const finished = new Date().toISOString();
  D.generated_at = finished.replace(/\.\d+Z$/, "+00:00");
  D.last_pull = {
    started_at: started, finished_at: finished, status: failures.length ? "partial" : "ok",
    note: failures.slice(0, 20).join(" | "), source: "vercel",
  };
  await write(D);
  return { ok: true, hubs: D.locations.length, done, added, failures, end: D.end, generated_at: D.generated_at, requests: g.requests, seconds: Math.round((Date.now() - t0) / 1000) };
}

function hasData(D, id) {
  const per = D.daily[String(id)];
  return !!per && Object.values(per).some(a => a.some(v => v != null));
}
