#!/usr/bin/env python3
"""
FREITTY · GBP — daily digest to Telegram (runs in GitHub Actions after the pull).

Same signals as «Що потребує уваги» on the dashboard:
  - last 7 days vs the average week of the 4 before (drops >= 30%, growth >= 50%, small bases ignored)
  - hubs with zero profile views this week
  - new reviews of 3★ or lower (last 2 days), unanswered ones flagged
  - posts rejected by Google (created in the last 2 days)

Needs repo secrets TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; DASHBOARD_URL (variable) adds a link.
Without the secrets it prints the digest and exits 0, so the workflow never fails because of it.
    python digest.py            # build + send (or print)
    python digest.py --dry-run  # print only
"""
from __future__ import annotations

import datetime as dt
import html
import json
import os
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent.resolve()
VIEWS = ["BUSINESS_IMPRESSIONS_DESKTOP_MAPS", "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
         "BUSINESS_IMPRESSIONS_MOBILE_MAPS", "BUSINESS_IMPRESSIONS_MOBILE_SEARCH"]
GROUPS = [("Перегляди", VIEWS, 100), ("Дзвінки", ["CALL_CLICKS"], 8),
          ("Маршрути", ["BUSINESS_DIRECTION_REQUESTS"], 8), ("Переходи на сайт", ["WEBSITE_CLICKS"], 8)]
DROP, UP = 0.30, 0.50


def build(data: dict) -> str:
    start = dt.date.fromisoformat(data["start"])
    locs = data["locations"]
    daily = data["daily"]
    n = len(next(iter(next(iter(daily.values())).values())))
    # data ends on the last day with any views (Google returns 0 for days it hasn't reported yet)
    last = n - 1
    while last > 0 and sum((daily[l["id"]].get(m) or [0] * n)[last] or 0 for l in locs for m in VIEWS) == 0:
        last -= 1
    end = start + dt.timedelta(days=last)

    def total(lid, metrics, a, b):
        return sum(v or 0 for m in metrics for v in (daily[lid].get(m) or [])[a:b + 1])

    def days(lid, a, b):
        arr = daily[lid].get(VIEWS[2]) or []
        return sum(1 for v in arr[a:b + 1] if v is not None)

    ca, ba, bb = last - 6, last - 34, last - 7
    crit, down, up = [], [], []
    for l in locs:
        lid = l["id"]
        cd, bd = days(lid, ca, last), days(lid, ba, bb)
        if not cd or not bd:
            continue
        vc, vb = total(lid, VIEWS, ca, last) / cd * 7, total(lid, VIEWS, ba, bb) / bd * 7
        if vb > 0 and vc == 0:
            crit.append(f"🔴 <b>{html.escape(l['name'])}</b>: нуль переглядів за тиждень (було ~{vb:.0f}/тиж.)")
            continue
        for label, metrics, min_base in GROUPS:
            cur, base = total(lid, metrics, ca, last) / cd * 7, total(lid, metrics, ba, bb) / bd * 7
            if base < min_base:
                continue
            pct = (cur - base) / base
            line = f"<b>{html.escape(l['name'])}</b> · {label} {pct:+.0%} ({cur:.0f} проти ~{base:.0f}/тиж.)"
            if pct <= -DROP:
                down.append((pct, "🟠 " + line))
            elif pct >= UP:
                up.append((-pct, "🟢 " + line))

    # reviews + rejected posts from the last 2 days
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)).isoformat()
    rv = data.get("reviews") or {}
    rcols = rv.get("cols", [])
    for row in rv.get("rows", []):
        r = dict(zip(rcols, row))
        if (r.get("create_time") or "") >= since and r.get("stars") and r["stars"] <= 3:
            txt = (r.get("comment") or "без тексту").replace("\n", " ")
            flag = "без відповіді" if not r.get("reply") else "є відповідь"
            crit.append(f"⭐ <b>{html.escape(locs[r['loc']]['name'])}</b>: відгук {r['stars']}★, {flag}. «{html.escape(txt[:140])}»")
    po = data.get("posts") or {}
    pcols = po.get("cols", [])
    rejected = [dict(zip(pcols, row)) for row in po.get("rows", [])]
    rejected = [p for p in rejected if p.get("state") == "REJECTED" and (p.get("create_time") or "") >= since]
    if rejected:
        crit.append(f"🚫 Google відхилив {len(rejected)} публікац{'ію' if len(rejected) == 1 else 'ії'}: " +
                    ", ".join(sorted({html.escape(locs[p['loc']]['name']) for p in rejected})))

    unanswered = sum(1 for row in rv.get("rows", []) if not dict(zip(rcols, row)).get("reply"))
    lines = [f"<b>FREITTY · Google Business</b>, дані по {end.strftime('%d.%m.%Y')}",
             f"Останні 7 днів проти середнього тижня за 4 попередні."]
    if crit:
        lines += ["", "<b>Терміново</b>", *crit]
    if down:
        lines += ["", "<b>Падіння</b>", *[t for _, t in sorted(down)][:12]]
    if up:
        lines += ["", "<b>Зростання</b>", *[t for _, t in sorted(up)][:8]]
    if not (crit or down):
        lines += ["", "✅ Нічого термінового: жоден хаб не просів на 30% і більше."]
    lines += ["", f"Відгуків без відповіді власника: {unanswered}."]
    url = os.environ.get("DASHBOARD_URL", "").strip()
    if url:
        lines.append(f'<a href="{html.escape(url)}">Відкрити дашборд</a>')
    return "\n".join(lines)


def send(text: str, token: str, chat_id: str) -> None:
    body = json.dumps({"chat_id": chat_id, "text": text[:4000], "parse_mode": "HTML", "disable_web_page_preview": True}).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        if r.status != 200:
            raise RuntimeError(f"Telegram HTTP {r.status}")


def main() -> int:
    data = json.loads((HERE / "site" / "data.json").read_text(encoding="utf-8"))
    text = build(data)
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip(), os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if "--dry-run" in sys.argv or not (token and chat):
        print(text)
        if not (token and chat):
            print("\n(TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set — digest printed, not sent)")
        return 0
    send(text, token, chat)
    print("Digest sent to Telegram.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
