# FREITTY · GBP dashboard

Google Business Profile stats for all FREITTY locations, refreshed automatically every day.

- **Dashboard** (Ukrainian), served from `site/` on Vercel. It covers all 26 hubs in the two GBP accounts, and has six tabs:
  - **Огляд**: KPIs against the previous period, compared only across hubs that have data in both periods. Also weekly signals (7 days vs the 4-week average), monthly activity, calls by hub, Maps share vs engagement, and the all-hubs table.
  - **Хаб**: one hub in detail, including where views come from, search intent, terms and recent posts.
  - **Пошуковий попит**: intent mix per hub, buying searches below Google's 15 threshold, new terms, and every term.
  - **Публікації**: posts from the GBP API, with days since the last post, a weekly grid, buttons, duplicates, and rejected or scheduled posts.
  - **Прогноз**: eight models with a backtest, weighted by accuracy, for the network (hubs active more than a year) and for each hub.
  - **Дзвінки**: the live CallRail log.
- **Design**: `site/styles.css` holds the tokens: Geist font, named text styles on the Tailwind scale, spacing tokens, flat surfaces, and Phosphor icons. Charts are hand-built SVG in `site/charts.js`, using the validated categorical palette.
- **Search intent**: `site/intent.js`. Terms that are already labelled in the GBP tracker use `site/intent_labels.json`. New terms are classified by rules, which agree with the tracker on 88% of terms and 90% of chart groups.
- **Data**: lives in a private Vercel Blob (`gbp/data.json`, about 2.5 MB): daily metrics since Nov 2024, monthly keywords, posts, reviews and profile facts. `site/data.json` in git is only the seed, served until the first refresh writes the blob.
- **Refresh, all on Vercel** (`lib/refresh.js`, Google calls in `lib/gbp.js`), about 25 seconds and 190 Google requests:
  - **Daily**: Vercel Cron calls `/api/cron/refresh` once a day between 14:00 and 14:59 UTC, i.e. 16:00–16:59 Kyiv in winter and 17:00–17:59 in summer (Hobby fires anywhere in the hour; cron runs in UTC). It is guarded by `CRON_SECRET`.
  - **«Оновити дані» button** in the header: `POST /api/refresh` for any signed-in user. A click within 10 minutes of a successful refresh is skipped, and a lock stops two runs at once.
  - Each run checks every GBP account for new profiles, re-pulls the last 14 days of metrics and keywords (540 days for a hub with no history yet), replaces posts, reviews and profile facts, and saves the blob. The page reads it through `/api/data`. Nothing is committed and there is no redeploy.
- **Trailing zeros**: Google returns zeros for days it hasn't reported yet, usually the last 2–3 days. The dashboard ends the data on the last day with any views, so those zeros never read as a drop.

## What's new (Nov 28): filters, health, export

- **Hub filter on every tab**: pick hubs one by one, or by group: type (FREITTY or partner), region, maturity, Google Ads. The choice is remembered per browser.
- **Compare with**: the previous period of equal length, or the same days a year earlier (52 weeks, so weekdays line up).
- **Overview**: US map, trends grid (small multiples) and ramp-up curves of new hubs. Hub launches and events from `site/events.json` show as ◆ marks on the monthly charts.
- **Hub page**: compare against another hub or the selection average. Posts are marked on the weekly chart. Facts from ClickUp: operator, CallRail numbers, links.
- **Відгуки**: reply rate and median reply time per hub against a 2-day target, review topics (negative vs positive mentions) and the rating trend.
- **Публікації**: posting frequency vs interaction rate, posts rejected by Google, and the share of mass duplicates.
- **Профілі**: a 17-point checklist per hub. It draws on Business Information API facts, photos, posts and reviews, and checks that the profile phone is the ClickUp CallRail number and that the website points to the hub's freitty.com page.
- **Експорт**: any dataset as Excel, CSV (`;` for Excel in the Ukrainian locale) or JSON, scoped by the hub filter and period, or every dataset in one Excel file.
- **Довідка** (`#help`): what each metric means and how comparisons are calculated.

### Hub facts from ClickUp

`locations.yaml` holds per-hub facts copied from the ClickUp list «Locations Directory» (901523229900): type, operator, CallRail numbers for Maps and Maps Ads, Maps, website and review links, coordinates, Google Ads status. Ask Claude to re-sync them when that list changes.


## One-time setup

In Vercel → the project → Settings:

1. **Storage → Create → Blob**, then connect the store to this project (all environments). This adds the Blob credentials automatically.
2. **Environment Variables**:
   - `GBP_TOKEN_JSON`: the full contents of `token.json` (the OAuth token of the Google login that manages the GBP locations).
   - `CRON_SECRET`: any random string of 16+ characters. Vercel sends it to the cron route.
3. **Redeploy**, then press «Оновити дані» once to write the first blob.

## Day to day

Nothing to do. Open the Vercel URL.

- If the header warns that the data is old, press «Оновити дані». If the button reports an error, the message says what failed. Cron logs are in Vercel → Logs, filtered by `/api/cron/refresh`.
- **Token revoked or expired** (the button says `Google token refresh failed`): fix it locally:
  1. Put `credentials.json` next to `pull_gbp.py`.
  2. Run `python pull_gbp.py --auth`.
  3. Paste the new `token.json` into the Vercel variable `GBP_TOKEN_JSON` and redeploy.
- **New location**: nothing to do. Every refresh lists the profiles of every GBP account the token can see. A profile not in the data yet is added with its full history (540 days). The overview then shows a «Новий профіль у GBP» signal until the hub gets its ClickUp facts in `locations.yaml` (type, operator, CallRail, page, coordinates); ask Claude to add them. Facts in `locations.yaml` are applied on every refresh. To keep a test or duplicate profile out, put its id in `ignore_locations`. A profile shows up only once the Google login behind `GBP_TOKEN_JSON` can see it, i.e. it sits in one of the two GBP accounts or that login is a manager on it.
- **Thresholds for the *Needs attention* tab**: edit `SIG` at the top of the signals section in `site/index.html`. The defaults are: a drop of 30% or more is red, growth of 50% or more is green, and locations with a small baseline are ignored.

## Local run (optional)

`npm run dev` serves the site at http://localhost:8765 with a fake sign-in (`/__dev/login`). There, «Оновити дані» calls Google for real (with the local `token.json`) and stores the data in `.devblob/` instead of Vercel Blob.

The Python scripts (`pull_gbp.py`, `data_io.py`) still work for one-off jobs on the local `gbp.db` and `site/data.json`, for example a full re-pull. They don't touch the Vercel Blob.

`credentials.json`, `token.json`, `gbp.db` and CSVs are git-ignored. Never commit them.
