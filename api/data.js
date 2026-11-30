// GET /api/data — the dashboard data (private Vercel Blob; the deployed site/data.json until the first refresh).
// Behind the Microsoft sign-in like the rest of the site.

import { currentUser } from "../lib/session.js";
import { readDataText, readSeed } from "../lib/store.js";

let cached = null; // { etag, text } per warm instance: the blob is only re-downloaded when it changed

export async function GET(request) {
  if (!(await currentUser(request))) return Response.json({ error: "signed_out" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  let source = "blob";
  try {
    const r = await readDataText(cached && cached.etag !== "seed" ? cached.etag : undefined);
    if (!r.notModified) cached = { etag: r.etag, text: r.text };
    if (cached.etag === "seed") source = "seed";
  } catch (e) {
    // Blob not connected yet (or down): serve the copy deployed with the site
    cached = cached || { etag: "seed", text: await readSeed() };
    source = `fallback: ${e.message}`.slice(0, 120);
  }
  return new Response(cached.text, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "X-Data-Source": source },
  });
}
