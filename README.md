# SNU campus map

A personal map of Seoul National University's Gwanak campus, with facility search and a building visit checklist. The data foundation is ready; the Mapbox website is the next stage.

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
