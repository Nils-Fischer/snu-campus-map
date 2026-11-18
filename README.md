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

`web/` is a Vite+ app with Mapbox GL (Standard style) and a Cloudflare Worker. The Worker serves the site and stores visits, favourites and notes in the D1 database `gwanak-passport`.

```sh
cd web
vp install
vp run data       # export places from the dataset to src/data/places.json
vp run dev:api    # local Worker and D1 on port 8787
vp dev            # site, with /api proxied to the Worker
vp run deploy     # build and deploy to Cloudflare
```

`vp run data` applies `data/web_translations.json` (English names, name corrections and normalized opening hours). It adds new untranslated entries as `null`; check them with `uv run python scripts/export_web_data.py --check`. Google photos for places inside buildings come from `GOOGLE_MAPS_API_KEY=... uv run python scripts/collect_google_photos.py`, which caches its matches in `data/google_places.json`. To exclude a bad photo, set `"status": "rejected"` on its entry.

`web/.env` holds `VITE_MAPBOX_TOKEN`. `web/.dev.vars` holds `SYNC_KEY`, which is also a Worker secret. To sync a device, open the site once with `#key=<SYNC_KEY>`, or tap the sync status and enter the key. Without the key, visits stay in that browser.
