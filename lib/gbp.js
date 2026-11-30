// Google Business Profile API calls for the Vercel refresh (a Node port of pull_gbp.py's fetchers).
// Auth: GBP_TOKEN_JSON = the whole token.json (client_id, client_secret, refresh_token).

const PERF = "https://businessprofileperformance.googleapis.com/v1";
const INFO = "https://mybusinessbusinessinformation.googleapis.com/v1";
const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1";
const V4 = "https://mybusiness.googleapis.com/v4";

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Google {
  constructor(tokenJson) {
    let t;
    try { t = JSON.parse(tokenJson || ""); } catch { throw new Error("GBP_TOKEN_JSON is not valid JSON"); }
    if (!t.refresh_token || !t.client_id || !t.client_secret) throw new Error("GBP_TOKEN_JSON lacks refresh_token / client_id / client_secret");
    this.t = t; this.access = null; this.exp = 0; this.requests = 0;
  }

  async token() {
    if (this.access && Date.now() < this.exp - 60000) return this.access;
    const r = await fetch(this.t.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: this.t.refresh_token, client_id: this.t.client_id, client_secret: this.t.client_secret }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Google token refresh failed: ${j.error || r.status} ${j.error_description || ""}`.trim());
    this.access = j.access_token; this.exp = Date.now() + (j.expires_in || 3600) * 1000;
    return this.access;
  }

  // GET with short backoff on 429 / 5xx (a Vercel function has 300 s in total)
  async get(url, params) {
    const u = new URL(url);
    for (const [k, v] of params instanceof URLSearchParams ? params : Object.entries(params || {})) u.searchParams.append(k, v);
    const waits = [2000, 5000, 12000, 20000];
    for (let attempt = 0; ; attempt++) {
      this.requests++;
      let r;
      try { r = await fetch(u, { headers: { Authorization: `Bearer ${await this.token()}` } }); }
      catch (e) { if (attempt >= waits.length) throw e; await sleep(waits[attempt]); continue; }
      if (r.status === 429 || r.status >= 500) {
        if (attempt >= waits.length) throw new Error(`HTTP ${r.status} on ${u.pathname.split("/").pop()}`);
        await sleep(waits[attempt]); continue;
      }
      if (!r.ok) {
        const txt = await r.text();
        let msg = txt.slice(0, 200);
        try { msg = JSON.parse(txt).error.message || msg; } catch {}
        throw new Error(`HTTP ${r.status}: ${msg}`);
      }
      return r.json();
    }
  }

  async *pages(url, params) {
    let pageToken;
    do {
      const d = await this.get(url, { ...params, ...(pageToken ? { pageToken } : {}) });
      yield d;
      pageToken = d.nextPageToken;
    } while (pageToken);
  }

  // ---- accounts / locations ----
  async accounts() { return (await this.get(`${ACCOUNTS}/accounts`)).accounts || []; }

  async locations(account) {
    const out = [];
    for await (const d of this.pages(`${INFO}/${account}/locations`, { readMask: "name,title,storefrontAddress,latlng,openInfo,metadata", pageSize: "100" }))
      out.push(...(d.locations || []));
    return out;
  }

  // ---- performance ----
  async daily(locationId, metrics, from, to) {
    const p = new URLSearchParams();
    metrics.forEach(m => p.append("dailyMetrics", m));
    const [fy, fm, fd] = from.split("-").map(Number), [ty, tm, td] = to.split("-").map(Number);
    Object.entries({
      "dailyRange.startDate.year": fy, "dailyRange.startDate.month": fm, "dailyRange.startDate.day": fd,
      "dailyRange.endDate.year": ty, "dailyRange.endDate.month": tm, "dailyRange.endDate.day": td,
    }).forEach(([k, v]) => p.append(k, String(v)));
    const body = await this.get(`${PERF}/locations/${locationId}:fetchMultiDailyMetricsTimeSeries`, p);
    const out = [];
    for (const s of body.multiDailyMetricTimeSeries || [])
      for (const d of s.dailyMetricTimeSeries || [])
        for (const dv of (d.timeSeries || {}).datedValues || []) {
          const { year, month, day } = dv.date || {};
          if (year && month && day) out.push([`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, d.dailyMetric, Number(dv.value || 0)]);
        }
    return out;
  }

  async keywords(locationId, year, month) {
    const out = [];
    for await (const d of this.pages(`${PERF}/locations/${locationId}/searchkeywords/impressions/monthly`, {
      "monthlyRange.startMonth.year": year, "monthlyRange.startMonth.month": month,
      "monthlyRange.endMonth.year": year, "monthlyRange.endMonth.month": month, pageSize: "100",
    })) {
      for (const k of d.searchKeywordsCounts || []) {
        const iv = k.insightsValue || {};
        if (iv.value != null) out.push([year, month, k.searchKeyword || "", Number(iv.value), 0]);
        else if (iv.threshold != null) out.push([year, month, k.searchKeyword || "", Number(iv.threshold), 1]);
      }
    }
    return out;
  }

  // ---- v4: posts, reviews, media ----
  async posts(accountId, locationId) {
    const out = [];
    for await (const d of this.pages(`${V4}/accounts/${accountId}/locations/${locationId}/localPosts`, { pageSize: "100" })) {
      for (const p of d.localPosts || []) {
        const media = p.media || [], ev = p.event || {}, sch = ev.schedule || {}, cta = p.callToAction || {};
        out.push({
          post_id: (p.name || "").split("/").pop(), create_time: p.createTime || "", update_time: p.updateTime || "",
          state: p.state || "", topic_type: p.topicType || "", summary: p.summary || "",
          cta_type: cta.actionType || "", cta_url: cta.url || "",
          media_format: media.length ? media[0].mediaFormat || "" : "", media_count: media.length,
          event_title: ev.title || "", event_start: gdate(sch.startDate, sch.startTime), event_end: gdate(sch.endDate, sch.endTime),
          search_url: p.searchUrl || "",
        });
      }
    }
    return out;
  }

  async reviews(accountId, locationId) {
    const out = []; let avg = null, total = null;
    for await (const d of this.pages(`${V4}/accounts/${accountId}/locations/${locationId}/reviews`, { pageSize: "50", orderBy: "updateTime desc" })) {
      if (d.averageRating != null) avg = d.averageRating;
      if (d.totalReviewCount != null) total = d.totalReviewCount;
      for (const r of d.reviews || []) {
        const reply = r.reviewReply || {}, who = r.reviewer || {};
        out.push({
          review_id: r.reviewId || (r.name || "").split("/").pop(), create_time: r.createTime || "", update_time: r.updateTime || "",
          stars: STARS[r.starRating] ?? null, comment: r.comment || "", reviewer: who.isAnonymous ? "" : who.displayName || "",
          reply: reply.comment || "", reply_time: reply.updateTime || "",
        });
      }
    }
    return { reviews: out, avg, total };
  }

  async profile(accountId, locationId) {
    const info = await this.get(`${INFO}/locations/${locationId}`, { readMask: "name,title,categories,regularHours,specialHours,profile,websiteUri,phoneNumbers,openInfo,metadata" });
    const cats = info.categories || {}, hours = (info.regularHours || {}).periods || [];
    const special = (info.specialHours || {}).specialHourPeriods || [];
    const today = new Date().toISOString().slice(0, 10);
    const meta = info.metadata || {}, phones = info.phoneNumbers || {};
    let media_total = null, last_photo = "", photos_90d = 0;
    if (accountId) {
      try {
        const m = await this.get(`${V4}/accounts/${accountId}/locations/${locationId}/media`, { pageSize: "100" });
        const items = m.mediaItems || [];
        media_total = m.totalMediaItemCount ?? items.length;
        const times = items.map(x => x.createTime || "").sort().reverse();
        last_photo = times[0] || "";
        const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
        photos_90d = times.filter(t => t >= cutoff).length;
      } catch { /* media is optional */ }
    }
    return {
      primary: (cats.primaryCategory || {}).displayName || "",
      additional: (cats.additionalCategories || []).map(c => c.displayName || ""),
      desc_len: ((info.profile || {}).description || "").length,
      hours_days: new Set(hours.map(p => p.openDay)).size,
      special_future: special.filter(p => gdate(p.startDate) >= today).length,
      website: info.websiteUri || "", phone: phones.primaryPhone || "", extra_phones: (phones.additionalPhones || []).length,
      open_status: (info.openInfo || {}).status || "",
      google_updated: !!meta.hasGoogleUpdated, pending_edits: !!meta.hasPendingEdits,
      maps_uri: meta.mapsUri || "", review_uri: meta.newReviewUri || "", place_id: meta.placeId || "",
      media_total, last_photo, photos_90d,
    };
  }
}

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

function gdate(d, t) {
  if (!d) return "";
  let s = `${String(d.year || 0).padStart(4, "0")}-${String(d.month || 0).padStart(2, "0")}-${String(d.day || 0).padStart(2, "0")}`;
  if (t) s += `T${String(t.hours || 0).padStart(2, "0")}:${String(t.minutes || 0).padStart(2, "0")}`;
  return s;
}
