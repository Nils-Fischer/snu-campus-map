# SNU Gwanak campus dataset

Public source snapshot reviewed **2026-11-17**. Start with [snu.duckdb](snu.duckdb), [building coverage CSV](processed/building_coverage.csv), and the [review report](../docs/snu-dataset-review.md).

## Coverage and limits

- **272 numbered entries**: 237 official-map entries and 35 independent/source-only references. These include complexes, wings, connectors, outdoor areas and historical sites. A complete physical building census is not proved.
- **991 Gwanak source facility entities**, **1177 observations across both campuses**, **1426 cached source responses**. Facilities include aggregates, office contacts, historical rooms, parking and notices; they are not a count of active businesses.
- All original 60 gaps have a coverage row and source checks. **Eight** have newer published facility listings; **six** have only added historical room references. **39** have purpose evidence but unavailable public facility details; **six** are checked connectors without separately published amenities; **one** is the demolished pool site. No absence of amenities was verified.
- **224 provisional visit candidates** remain from the original map. Complex parent numbers, connectors, outdoor areas and the demolished pool site are excluded. Reference-only entries remain outside this goal. Storage and utility entries need access checks.
- **244 building/reference points**, **982 facility points**, **9 unplaced facilities**. Points are source or marked fallbacks, not surveyed entrances. No footprints were acquired.
- All 192 original flags remain: **64 resolved**, **32 superseded**, **96 unresolved**. The expanded ledger has **305 rows** and **134 current unresolved flags**. Flags are not distinct places.

The [review report](../docs/snu-dataset-review.md) gives the ten-number reconciliation, added references, source failures, remaining issues and exact next checks. **910 remains unresolved**: planned demolition does not prove present identity. Building suffixes are never stripped. Facility crosswalks do not establish building aliases.

## Files and tables

Every catalogued table has UTF-8 BOM CSV, compressed Parquet, and a DuckDB table. [catalog.json](processed/catalog.json) gives counts and schemas. GeoJSON uses `[longitude, latitude]` and stable IDs: [buildings](processed/buildings.geojson), [amenities](processed/amenities.geojson), [places](processed/places.geojson).

| Table | Meaning |
| --- | --- |
| buildings | Numbered inventory, physical type, confidence, evidence, access limits, provisional goal and coordinate role. |
| building_coverage | One row per building/reference; source facility and historical room counts, research state and next verification. |
| building_coverage_checks | Per-source checks for every original gap, including failed/unproductive checks. |
| building_relations | Part-of and possible-alias references; no implicit building-ID merge. |
| amenities / other_campus_amenities | Gwanak entities and separate Yeongeon entities; record scope distinguishes aggregates and historical records. |
| observations / claims | Original extracted claims, source locators, match methods, dates and selected values. |
| amenity_id_crosswalk | Every previous facility ID maps to retained, merged or split targets through stable observations. |
| facility_relations | Aggregate listings and their floor/court source records; not identity merges. |
| opening_hours | Raw schedules, day/season/service scopes and limited parsed intervals. Conditions remain in text. |
| quality_issues / resolution_register | Full retained flag ledger, decisions, evidence, replacement flags and next checks. |
| sources / source_reviews | Raw paths, URLs, retrieval times, HTTP statuses, byte counts, hashes and source limitations. |
| historical_room_references | 174 room rows from an attachment to a 2021 notice; no current-use claim. |
| search_index_records | Number-search records, including legacy parking/notice references; not confirmed additional facilities. |
| notices / notice_media / notice_reviews | Dated text, cached images, unverified OCR and reviewed facts/expired exceptions. |
| source_table_rows / documents | Preserved source tables and searchable source text. |
| categories / places / map_extra_features | Map categories, unnumbered places, and extra source features. |
| accessibility_buildings | Building-level accessible-restroom references; no surveyed route/toilet placement. |
| visits | Empty personal-visit template. No visits were invented. |

## Rules and dated claims

Building numbers are strings. IDs such as `gwanak:500`, `gwanak:501` and `gwanak:500A` remain separate. Map facility IDs use `snu_amenity:<source ID>`; other entities use stable source-derived IDs. Consult the ID crosswalk when migrating old entity references. Keep personal visits in a separate application database; a rebuild replaces the template.

Source selection does not prove current operation. `verified_at`, `status_verified_at` and `is_currently_open` remain unknown. Different staffed/unmanned, term/vacation, meal and holiday scopes must not be flattened. An old schedule after a closure is historical. Historical room records must not be presented as current public amenities.

Preserved dated announcements include: library café closure on 2026-02-26 at 14:00 and integration into the shop; GS25 library shop reopening on 2026-03-18 with 24-hour year-round operation; bookstore weekday 09:00–18:00 and weekend/holiday closure from 2026-01-01; Mega Coffee opening at 32-1 floor 1 on 2026-11-12. These are source announcements, not visits.

Five images supply selected facts in [curation.json](curation.json). Two additional temporary-closure images have reviewed facts in `notice_reviews`. OCR is not fully verified. [research_curation.json](research_curation.json) holds building decisions, source locators and coverage review notes; [review_baseline.json](review_baseline.json) is the migration/flag audit ledger, not a test fixture.

## Query and rebuild

```sh
uv run python - <<'PYCODE'
import duckdb
db = duckdb.connect('data/snu.duckdb', read_only=True)
db.sql("SELECT building_number, name_ko, research_status, next_verification FROM building_coverage ORDER BY building_number").show()
db.sql("SELECT issue_type, entity_id, review_reason FROM quality_issues WHERE reproduced_in_current_build AND resolution_status='unresolved'").show()
PYCODE
```

`cafes` and `visit_checklist` are convenience views. Parquet works directly with DuckDB `read_parquet`.

Offline rebuild from the original workspace:

```sh
uv sync
uv run python scripts/build_dataset.py
uv run python scripts/validate_dataset.py
uv run python scripts/write_review_report.py
uv run python scripts/package_dataset.py
```

For uncached acquisition use `collect.py`, `collect_updates.py`, `collect_notice_media.py`, and `collect_research.py` through `uv run python`. Apple Vision OCR uses `swift scripts/ocr_notice_media.swift`; cached OCR permits offline rebuild elsewhere. Successful source responses are reused. For a new snapshot, retain this raw cache and use a new directory.

The compact [ZIP](snu-campus-data.zip) contains query-ready data, decisions, docs and scripts. Raw sources remain in the workspace, so ZIP-only queries work but a full rebuild/source-hash validation needs the raw cache. The [validation result](processed/validation.json), [package validation](package_validation.json), [export manifest](export_manifest.json), and [archive checksum](snu-campus-data.zip.sha256) record integrity. Reuse licences and source completeness are not established.
