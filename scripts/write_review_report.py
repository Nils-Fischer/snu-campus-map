"""Write the data guide and evidence report from the current exported database."""

import json
from pathlib import Path
import duckdb

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
db = duckdb.connect(str(DATA / "snu.duckdb"), read_only=True)


def scalar(q):
    return db.execute(q).fetchone()[0]


def rows(q):
    return db.execute(q).fetchall()


def mdtable(headers, data):
    return "\n".join(
        [
            "| " + " | ".join(headers) + " |",
            "| " + " | ".join("---" for _ in headers) + " |",
        ]
        + [
            "| " + " | ".join(str(v) if v is not None else "unknown" for v in r) + " |"
            for r in data
        ]
    )


buildings = scalar("select count(*) from buildings")
ref = scalar("select count(*) from buildings where inventory_status='reference_only'")
amenities = scalar("select count(*) from amenities")
observations = scalar("select count(*) from observations")
sources = scalar("select count(*) from sources")
visits = scalar("select count(*) from visit_checklist")
points = scalar("select count(*) from amenities where latitude is not null")
bpoints = scalar("select count(*) from buildings where latitude is not null")
ledger = scalar("select count(*) from quality_issues")
active = scalar(
    "select count(*) from quality_issues where reproduced_in_current_build and resolution_status='unresolved'"
)
base_resolved = scalar(
    "select count(*) from quality_issues where baseline_flag and resolution_status='resolved'"
)
base_superseded = scalar(
    "select count(*) from quality_issues where baseline_flag and resolution_status='superseded'"
)
base_unresolved = scalar(
    "select count(*) from quality_issues where baseline_flag and resolution_status='unresolved'"
)
checks = scalar("select count(*) from building_coverage_checks")
validation = json.loads((DATA / "processed/validation.json").read_text())
coverage_table = mdtable(
    ["State for original 60 gaps", "Entries"],
    rows(
        "select research_status,count(*) from building_coverage where initially_without_facilities group by 1 order by 1"
    ),
)
base_table = mdtable(
    ["Original flag category", "Decision", "Flags"],
    rows(
        "select issue_type,resolution_status,count(*) from quality_issues where baseline_flag group by 1,2 order by 1,2"
    ),
)
active_table = mdtable(
    ["Open current category", "Flags"],
    rows(
        "select issue_type,count(*) from quality_issues where reproduced_in_current_build and resolution_status='unresolved' group by 1 order by 1"
    ),
)
new_table = mdtable(
    ["Original gap", "Newer published listings", "Historical room listings"],
    rows(
        "select building_number,published_facility_record_count,historical_facility_record_count from building_coverage where initially_without_facilities and facility_record_count>0 order by building_number"
    ),
)
missing_table = mdtable(
    ["Facility ID", "Source name", "Building"],
    rows(
        "select amenity_id,name_ko,building_number from amenities where latitude is null order by amenity_id"
    ),
)
reference_table = mdtable(
    ["Open building reference", "Why it remains open"],
    rows(
        "select b.building_number,b.inventory_reason from buildings b join quality_issues q on b.building_id=q.entity_id where q.issue_type='building_missing_from_inventory' and q.resolution_status='unresolved' and q.reproduced_in_current_build order by b.building_number"
    ),
)
report = f"""# SNU Gwanak dataset review

Reviewed 2026-11-17. Public source research and cached-data review only. No personal visits, surveyed entrances, live opening checks or building footprints were added.

## Result and scope

The exports contain **{buildings} numbered entries**: 237 original map entries and {ref} independent or source-only references. They contain **{amenities} Gwanak source facility entities**, **{observations} observations across both campuses**, and **{sources} hashed source responses**. Facility entities include aggregates, office contacts, historical room records, parking and notices; this is not a count of distinct active businesses.

There are **{bpoints} building/reference points**, **{points} facility points**, and **{amenities - points} unplaced facility entities**. Coordinate roles distinguish amenity, building fallback, parking fallback and court-area points. No point is claimed as a surveyed entrance. A parent-complex point does not locate every wing.

The provisional visit view contains **{visits} original map candidates**. Six connectors, two outdoor practice areas, the outdoor performance area, the demolished pool site, and the three complex parent entries (500, 919, 946) are excluded. Independent reference entries remain outside the goal. Storage and utility buildings remain provisional candidates; this does not grant access. **A complete physical building census has not been established.**

## Inventory evidence

The original map building endpoint and all original IDs remain. Number-specific searches were made for every original gap and additional numbers. The broad official map search for `동` returned 487 index records and no new building IDs beyond the original list. The classroom coordinate response had 88 rows and no extra numbers. These are service responses, not proof of completeness. The index also contains old parking references; those stay in `search_index_records` instead of being treated as new active outlets.

Independent checks found these relationships:

| Reference | Evidence and decision |
| --- | --- |
| 60-1 | The [2026 safety plan](https://psir.snu.ac.kr/event/download?filename=%2Fevent_attachment%2F20260512%2F2026051215112582541.pdf), PDF p100, and an [official outage notice](https://health.snu.ac.kr/일반공지/?mod=document&uid=5751) identify the lawn underground parking structure. Its point is a named parking point, not the café entrance. |
| 71-1 | [Sports operator directions](https://athletics.snu.ac.kr/about/directions) distinguish this teaching/research sports building from gym 71. |
| 104-4 | The [semiconductor institute](https://isrc.snu.ac.kr/) independently gives 104, 104-1 and 104-4 in its address. An official AED record supplies an approximate point. |
| 303 | The [Haedong centre](https://haec.snu.ac.kr/about) gives building 303 and a completion ceremony on 2024-04-25. |
| 500A | The cooperative table uses this suffix. Same-shop contact evidence supports a facility crosswalk; it does not prove that 500A aliases 501. **Unresolved building identity.** |
| 501 | The [college facility table](https://science.snu.ac.kr/campus-life/facility) names this wing; the [2026 access notice](https://physics.snu.ac.kr/boards/notice?bbsidx=15671&md=v) explicitly includes 501–504 in complex 500. Parent and wing IDs remain separate. |
| 901 | The [current residence summary](https://www.snu.ac.kr/campuslife/facilities/dorm) and [food operator](https://snudorm.snu.ac.kr/생활안내/편의시설/음식/) independently name 901. |
| 908 | Older printed material and the general directory use 908. The residence operator locates the same shop contact at 916. Facility identity can be linked; building alias, renumbering or demolition is **unproven**. |
| 910 | A [2007 SNU notice](https://www.snu.ac.kr/snunow/snu_story?bbsidx=75269&md=v) planned demolition; a 2026 guide still cites ATMs. No checked source proves demolition completion, present identity, or the ATM successor location. **Unresolved.** |
| 919A | The [residence summary](https://www.snu.ac.kr/campuslife/facilities/dorm) enumerates 919A–D. Retained as a wing within parent 919. The restaurant operator's B1 floor claim still differs from the guide/map floor 1. |

The additional-number search also retained 502–504, 919B–D, 946A–B and 944; network service notices cite 16A, 16M, 58-1, 200A/B and 122A/C/D/E/F/G/H/I. Older map references 907 and 909 remain historical references. The college library page adds an unresolved 202 versus 75-1 reference. These 25 additional entries are not 25 newly proven current physical buildings. [2024 network notice](https://bcs.snu.ac.kr/bbs/board.php?bo_table=sub6_2&wr_id=822), [BK residence wing table](https://snudorm.snu.ac.kr/생활관-정보/bk생활관/bk생활관-소개/시설안내/), [college library page](https://cals.snu.ac.kr/research/affiliated-facilities).

The 2026 safety plan supplies contextual inspection groups, not a full numbered census. Printed map upload dates are not revision dates. `building_relations` records part-of and possible-alias relationships without merging IDs. `inventory_confidence` concerns the stated identity decision; physical presence and access remain separately unknown.

The [official college article on hidden spaces](https://science.snu.ac.kr/newsroom/view/2/11/1103) says pool 106 was demolished in 2021 and describes remaining wall/tank traces and a park. A [2021 demolition notice](https://imbg.snu.ac.kr/category/board-203-GN-ZJ8xlqQC-20230922104837/?board_mode=VIEW&bid=4317) supports the dated work. It is exported as a demolished site, not an operating pool. The article also describes abandoned bungalows; it does not establish the condition of each numbered bungalow today.

## All 60 original gaps

Every original gap has a coverage record and number-specific official map search, with **{checks} recorded source checks** in total. Checked sources include map details, the guide, the SNU directory and relevant college/operator sources. Each check records whether it yielded an extracted facility claim, a purpose/reference, an HTTP failure, or no building-specific public detail. Those last outcomes do not prove that a building has no amenities.

{coverage_table}

**Eight buildings have newer public facility listings. Six other buildings have only one added historical room record each.** The six records are from the labelled space-inventory section of an attachment to a 2021 engineering notice. They do not establish current facilities. The 174 historical room rows are also retained in a separate table. Remaining warehouse/residence/utility entries have purpose evidence and stated information limits. The six connector reviews found no separately published amenity in the checked sources; absence remains unverified.

{new_table}

Newer evidence includes the [quantum centre contact](https://nextquantum.snu.ac.kr/), [2025-12-31 institute room inventory](https://snulamp.snu.ac.kr/유전공학연구소_2026/), [incubator programme](https://startup.snu.ac.kr/sub1_3_g.php), [instrument reservation page](https://irf.snu.ac.kr/possessed_device/possessed_device.php?sk=XRD), [wind laboratory contact](https://mana.snu.ac.kr/introduction/contact), [sloshing facility page](https://naoe.snu.ac.kr/research/facility?facidx=3), [917 residence facilities](https://snudorm.snu.ac.kr/생활관-정보/학생생활관/대학원생활관/917동/), and [IVI headquarters contact](https://www.ivi.int/contact-us/). A listing is not a current open-door check. Residence rooms are controlled spaces; laboratories need manager approval.

## Review ledger and extraction fixes

All **192 original flags remain**: **{base_resolved} resolved**, **{base_superseded} superseded by corrected comparisons**, and **{base_unresolved} unresolved**. Superseded does not mean the operating fact was proved. The expanded ledger has **{ledger} rows**, including newly exposed issues and resolved placement flags. The current build has **{active} unresolved flags**. Flags can overlap one place and must not be read as a venue count.

{base_table}

Changes include:

- Parse bare `지하` as B1; parse repeated floor labels and retain aggregate floor extents. Prevent an unknown floor from joining two known different floors. Prevent different rooms from joining through a shared name or phone.
- Keep multi-floor and court-group summaries separate from individual outlets/courts. Add `facility_relations`. Preserve map IDs and provide `amenity_id_crosswalk` for every earlier facility ID, including splits.
- Correct the partial removal of a 070 phone number from the Prepper name. Keep distinct office contacts and floor-specific study/parking records.
- Normalize interval punctuation and repeated day labels; prefer a specific map day over its daily fallback while retaining all structured source slots. Keep staffed/unmanned, seasonal, meal and break conditions in schedule records.
- Reclassify map amenity 874 as a historical December 2024 outage notice. Preserve its raw name, category and body; no replacement library was invented.
- Retain library 5 from its linked map record and add college evidence, while keeping the empty detail response and the 202/75-1 location issue open.
- Preserve the dated library café closure, GS25 reopening/24-hour claim, 2026 bookstore hours, and Mega Coffee opening at 32-1. Two further images confirm the 2025 Dongwon café and restaurant reopenings. The café image gives weekday 08:15–17:45 and Saturday/public-holiday closure; Sunday is not separately specified.
- Visually checked temporary Gong Cha and Student Center closure images are recorded as expired exceptions. They do not replace November schedules. The dated temporary travel-agency move to 940 floor 3 has no verified return date and remains in the notice review notes.

Five images supply selected operating facts in `curation.json`; two further images have selected temporary facts in `notice_reviews`. This is not full OCR verification. Other image OCR remains explicitly unverified.

{active_table}

## What still needs verification

The full issue reasons, source URLs, checked sources and next actions are in `resolution_register` and `building_coverage_checks`.

{reference_table}

Unplaced facilities:

{missing_table}

Of the original 14 unplaced facilities, eight are now located or linked to a source-located entity; six remain unplaced. Three newly extracted services in wings 502/503 add unplaced records, giving {amenities - points} total. Do not reuse the common 500-complex point as proof of a 502/503 service location. The official named tennis-area points locate groups/courts approximately; a nearby parking point was not substituted for the auxiliary sports field.

Facilities Management must provide a current building/wing register and number crosswalk to settle physical completeness, old residence references, and unknown suffixes. Operators must confirm unresolved floors, room identities, schedule scopes, branch phones, and the old 910 ATMs. Hoam responses did not provide useful room-level details; some department paths returned 404, while the quantum home page supplied a usable contact. A permitted site visit can record entrances, visible operating notices and public access, and can distinguish adjoining physical wings. No visits were inferred. Footprints remain unavailable; the cached optional Overpass request returned 406.

## Validation and rebuild

The cached-data validator passed **{validation["checks"]} checks** over **{len(validation["tables"])} tables** and **{validation["source_checksum_checks"]} source hashes**. It verifies IDs and relationships, every CSV/Parquet/DuckDB value, source bytes/hashes, campus/coordinate bounds and provenance, GeoJSON agreement, review links, crosswalk coverage and empty visits. These are integration/data-integrity checks, not change-detection tests. Physical completeness and present opening hours are not asserted.

Run from the original workspace:

```sh
uv run python scripts/build_dataset.py
uv run python scripts/validate_dataset.py
uv run python scripts/write_review_report.py
uv run python scripts/package_dataset.py
```

`collect_research.py` uses `research_sources.json` and the saved gap list to reproduce research acquisition. The full raw cache stays in the workspace. The ZIP includes exports, database, decisions, docs and scripts. `package_validation.json` checks ZIP CRCs, exact membership, every member SHA-256, and the actual extracted database. The archive checksum is in `snu-campus-data.zip.sha256`.
"""
(ROOT / "docs/snu-dataset-review.md").write_text(report)
guide = f"""# SNU Gwanak campus dataset

Public source snapshot reviewed **2026-11-17**. Start with [snu.duckdb](snu.duckdb), [building coverage CSV](processed/building_coverage.csv), and the [review report](../docs/snu-dataset-review.md).

## Coverage and limits

- **{buildings} numbered entries**: 237 official-map entries and {ref} independent/source-only references. These include complexes, wings, connectors, outdoor areas and historical sites. A complete physical building census is not proved.
- **{amenities} Gwanak source facility entities**, **{observations} observations across both campuses**, **{sources} cached source responses**. Facilities include aggregates, office contacts, historical rooms, parking and notices; they are not a count of active businesses.
- All original 60 gaps have a coverage row and source checks. **Eight** have newer published facility listings; **six** have only added historical room references. **39** have purpose evidence but unavailable public facility details; **six** are checked connectors without separately published amenities; **one** is the demolished pool site. No absence of amenities was verified.
- **{visits} provisional visit candidates** remain from the original map. Complex parent numbers, connectors, outdoor areas and the demolished pool site are excluded. Reference-only entries remain outside this goal. Storage and utility entries need access checks.
- **{bpoints} building/reference points**, **{points} facility points**, **{amenities - points} unplaced facilities**. Points are source or marked fallbacks, not surveyed entrances. No footprints were acquired.
- All 192 original flags remain: **{base_resolved} resolved**, **{base_superseded} superseded**, **{base_unresolved} unresolved**. The expanded ledger has **{ledger} rows** and **{active} current unresolved flags**. Flags are not distinct places.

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
"""
(DATA / "README.md").write_text(guide)
print("Updated data/README.md and docs/snu-dataset-review.md")
