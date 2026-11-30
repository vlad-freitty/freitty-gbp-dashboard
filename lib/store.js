// Where the dashboard data lives on Vercel: one private Vercel Blob, "gbp/data.json".
// Until the first refresh writes it, the copy deployed with the site (site/data.json) is the seed.

import { readFile, writeFile, mkdir, rm, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import * as vercelBlob from "@vercel/blob";

// npm run dev: DEV_BLOB_DIR swaps Vercel Blob for plain files, so the refresh can run end to end locally
const devDir = process.env.DEV_BLOB_DIR;
const fileBlob = {
  async get(p, o = {}) {
    const f = join(devDir, p);
    try {
      const etag = String((await stat(f)).mtimeMs);
      if (o.ifNoneMatch === etag) return { statusCode: 304, stream: null, blob: { etag } };
      return { statusCode: 200, stream: new Blob([await readFile(f)]).stream(), blob: { etag } };
    } catch { return null; }
  },
  async put(p, body) { const f = join(devDir, p); await mkdir(dirname(f), { recursive: true }); await writeFile(f, body); },
  async del(p) { await rm(join(devDir, p), { force: true }); },
};
const { get, put, del } = devDir ? fileBlob : vercelBlob;

const DATA = "gbp/data.json";
const LOCK = "gbp/refresh-lock.json";

async function readJson(pathname, opts = {}) {
  const r = await get(pathname, { access: "private", useCache: false, ...opts });
  if (!r) return null;
  if (r.statusCode === 304) return { notModified: true, etag: r.blob.etag };
  const text = await new Response(r.stream).text();
  return { text, etag: r.blob.etag };
}

export async function readSeed() {
  return readFile(join(process.cwd(), "site", "data.json"), "utf8");
}

/** Current data as text + etag. Pass the etag you hold to get { notModified } back cheaply. */
export async function readDataText(etag) {
  const r = await readJson(DATA, etag ? { ifNoneMatch: etag } : {});
  if (r) return r;
  return { text: await readSeed(), etag: "seed" };
}

export async function writeData(obj) {
  await put(DATA, JSON.stringify(obj), {
    access: "private", allowOverwrite: true, addRandomSuffix: false,
    contentType: "application/json", cacheControlMaxAge: 60,
  });
}

/** A crude cross-instance lock so two clicks don't run two pulls at once. */
export async function takeLock(by, staleMs = 6 * 60 * 1000) {
  const r = await readJson(LOCK).catch(() => null);
  if (r && r.text) {
    try {
      const l = JSON.parse(r.text);
      if (Date.now() - Date.parse(l.started_at) < staleMs) return { ok: false, lock: l };
    } catch { /* broken lock file: take it over */ }
  }
  await put(LOCK, JSON.stringify({ started_at: new Date().toISOString(), by }), {
    access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json", cacheControlMaxAge: 60,
  });
  return { ok: true };
}

export async function releaseLock() {
  await del(LOCK).catch(() => {});
}
