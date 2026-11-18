# SNU campus map

A personal map of Seoul National University's Gwanak campus, with facility search and a building visit checklist. The website, Gwanak Passport, is in `web/` and runs at https://gwanak-passport.nils-fischer7.workers.dev.

The current snapshot contains 272 numbered entries and 991 facility records. These include building references, complexes, wings, and historical records. Complete physical coverage and current opening hours remain unverified.

## Start

```sh
uv sync --frozen
uv run python scripts/validate_dataset.py
```

Open [the data guide](data/README.md) for table descriptions and SQL examples. The dataset is available as [DuckDB](data/snu.duckdb), [Parquet and CSV](data/processed/), [building GeoJSON](data/processed/buildings.geojson), and a [ZIP package](data/snu-campus-data.zip).

## Project files

- `data/raw/`: original source snapshots and their URL, retrieval time, and checksum manifest.
- `data/processed/`: linked datasets, source claims, coverage checks, and review decisions.
- `scripts/`: source collection, data extraction, local OCR, validation, and packaging.
- `docs/`: source audits, the collection plan, and the [review report](docs/snu-dataset-review.md).

Raw snapshots and the dataset are included in this repository. Virtual environments, caches, and collection logs are excluded. Dataset bytes are preserved by Git so source checksums remain valid.

## Rebuild from cached sources

```sh
uv run python scripts/build_dataset.py
uv run python scripts/validate_dataset.py
uv run python scripts/write_review_report.py
uv run python scripts/package_dataset.py
```

Keep personal visits in a separate application database. The generated `visits` table is an empty template. Inspect [building coverage](data/processed/building_coverage.csv) and the review report before treating the provisional checklist as complete.

## Website

`web/` uses TanStack Start, Solid 2, and Vite+. The campus views are written in ReactiveScript. A Cloudflare Worker renders the site and serves `/api/*`. The site uses Mapbox GL, Better Auth for Google sign-in, prepared SQL against the D1 database `gwanak-passport`, and the R2 bucket `gwanak-passport-photos`.

```sh
cd web
vp install
vp run data       # export places from the dataset to src/data/places.json
vp run db:migrate:local
vp dev            # site and API in the local Worker
vp run deploy     # build and deploy to Cloudflare
```

`vp run data` applies `data/web_translations.json` (English names, name corrections and normalized opening hours). It adds new untranslated entries as `null`; check them with `uv run python scripts/export_web_data.py --check`. Google photos for places inside buildings come from `GOOGLE_MAPS_API_KEY=... uv run python scripts/collect_google_photos.py`, which caches its matches in `data/google_places.json`. To exclude a bad photo, set `"status": "rejected"` on its entry.

Signed-out visitors keep their visits in the browser. On sign-in, the app merges them into the account. Signed-in users can add photos to a place; the browser resizes each one to WebP (at most 1600 px) before the upload, and only the owner can see or delete it.

`web/.env` holds `VITE_MAPBOX_TOKEN`. `web/.dev.vars` holds the Worker variables for local development:

| Variable | Value |
| --- | --- |
| `BETTER_AUTH_SECRET` | A random secret, for example from `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | The site origin: `http://localhost:5173` locally, the production origin in Cloudflare |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google OAuth client |
| `OWNER_EMAIL` | The Google account that gets the visits from before accounts existed |

In Google Cloud Console, open APIs & Services > Credentials and create a "Web application" OAuth client ID. Add `http://localhost:5173/api/auth/callback/google` and `https://<production origin>/api/auth/callback/google` as redirect URIs, with the matching JavaScript origins.

For a first deployment with accounts, run the following commands.

```sh
cd web
vp exec wrangler r2 bucket create gwanak-passport-photos
vp exec wrangler secret put BETTER_AUTH_SECRET
vp exec wrangler secret put BETTER_AUTH_URL       # for example https://gwanak-passport.<account>.workers.dev
vp exec wrangler secret put GOOGLE_CLIENT_ID
vp exec wrangler secret put GOOGLE_CLIENT_SECRET
vp exec wrangler secret put OWNER_EMAIL
vp exec wrangler secret delete SYNC_KEY           # the old shared key is no longer used
vp run db:migrate                                 # wrangler d1 migrations apply gwanak-passport --remote
vp run deploy
```

The marks from before accounts have no user. When the `OWNER_EMAIL` account signs in, the Worker gives them to that account.
