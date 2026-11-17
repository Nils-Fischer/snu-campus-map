"""Validate exported data against its cached sources and linked tables."""

import csv
import hashlib
import json
import math
from pathlib import Path

import duckdb
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/processed"
catalog = json.loads((OUT / "catalog.json").read_text())
checks = []


def check(condition, message):
    if not condition:
        raise ValueError(message)
    checks.append(message)


tables = {}
for item in catalog["tables"]:
    name = item["table"]
    table = pq.read_table(OUT / (name + ".parquet"))
    tables[name] = table.to_pylist()
    check(table.num_rows == item["rows"], f"{name}: catalog and Parquet agree")
    with (OUT / (name + ".csv")).open(encoding="utf-8-sig", newline="") as stream:
        csv_rows = list(csv.DictReader(stream))
    check(len(csv_rows) == table.num_rows, f"{name}: CSV and Parquet agree")
    check(
        all(
            csv_row == {k: "" if v is None else str(v) for k, v in row.items()}
            for csv_row, row in zip(csv_rows, tables[name])
        ),
        f"{name}: every CSV field agrees with Parquet",
    )

unique_fields = {
    "buildings": "building_id",
    "amenities": "amenity_id",
    "other_campus_amenities": "amenity_id",
    "observations": "observation_id",
    "claims": "claim_id",
    "opening_hours": "hours_id",
    "sources": "source_id",
    "places": "place_id",
    "source_table_rows": "source_record_id",
    "quality_issues": "issue_id",
    "accessibility_buildings": "feature_id",
    "building_coverage": "building_id",
    "building_coverage_checks": "check_id",
    "resolution_register": "resolution_id",
    "source_reviews": "source_id",
}
for name, field in unique_fields.items():
    values = [r[field] for r in tables[name]]
    check(
        all(values) and len(set(values)) == len(values), f"{name}: unique non-empty IDs"
    )

buildings = {r["building_id"] for r in tables["buildings"]}
amenities = {
    r["amenity_id"] for r in tables["amenities"] + tables["other_campus_amenities"]
}
observations = {r["observation_id"] for r in tables["observations"]}
sources = {r["source_id"] for r in tables["sources"]}
check(
    all(
        not a["building_id"] or a["building_id"] in buildings
        for a in tables["amenities"]
    ),
    "Gwanak amenities: building links exist",
)
check(
    all(
        o["amenity_id"] in amenities and o["source_id"] in sources
        for o in tables["observations"]
    ),
    "Observations: entity and source links exist",
)
entity_rows = {
    r["amenity_id"]: r for r in tables["amenities"] + tables["other_campus_amenities"]
}
check(
    all(
        json.loads(c["value_json"]) == entity_rows[c["amenity_id"]].get(c["field"])
        and c["source_id"]
        == entity_rows[c["amenity_id"]].get(c["field"] + "_source_id")
        for c in tables["claims"]
        if c["selected"]
    ),
    "Selected claims: values and source IDs agree with canonical entity fields",
)
for name in ("claims", "opening_hours"):
    check(
        all(
            r["amenity_id"] in amenities
            and r["observation_id"] in observations
            and r["source_id"] in sources
            for r in tables[name]
        ),
        f"{name}: entity, observation and source links exist",
    )
check(
    all(
        b["inventory_status"] == "official_map" or not b["visit_goal_candidate"]
        for b in tables["buildings"]
    ),
    "Reference-only buildings cannot enter the visit goal",
)
check(
    all(
        b["latitude"] is not None and b["longitude"] is not None
        for b in tables["buildings"]
        if b["visit_goal_candidate"]
    ),
    "Visit candidates have coordinates",
)
check(not tables["visits"], "No personal visits were inferred")
check(
    all(r["campus"] == "gwanak" for r in tables["amenities"]),
    "Gwanak table excludes other-campus records",
)
check(
    {r["building_id"] for r in tables["building_coverage"]} == buildings,
    "Coverage: one row for every building/reference",
)
check(
    all(
        r["building_id"] in buildings and r["source_id"] in sources
        for r in tables["building_coverage_checks"]
    ),
    "Coverage checks: building and source links exist",
)
check(
    all(
        r["building_id"] in buildings
        and r["related_building_id"] in buildings
        and not r["merged"]
        for r in tables["building_relations"]
    ),
    "Building relationships: valid endpoints and no implicit ID merges",
)
check(
    all(r["amenity_id"] in amenities for r in tables["amenity_id_crosswalk"]),
    "Amenity migration: every target ID exists",
)
issue_ids = {r["issue_id"] for r in tables["quality_issues"]}
check(
    {r["issue_id"] for r in tables["resolution_register"]} == issue_ids,
    "Review: every retained issue has a resolution record",
)
check(
    all(
        set(json.loads(r["evidence_source_ids_json"])) <= sources
        for r in tables["resolution_register"]
    ),
    "Review: all evidence source IDs exist",
)
check(
    all(r["source_id"] in sources for r in tables["source_reviews"]),
    "Source reviews: all reviewed responses exist",
)
check(
    all(
        r["parent_amenity_id"] in amenities
        and r["amenity_id"] in amenities
        and not r["identity_merged"]
        for r in tables["facility_relations"]
    ),
    "Facility relationships: valid IDs and no implicit merges",
)
check(
    all(
        r["source_id"] in sources
        for r in tables["search_index_records"] + tables["historical_room_references"]
    ),
    "Search and historical room references: sources exist",
)
check(
    all(
        r["next_verification"]
        for r in tables["resolution_register"]
        if r["status"] == "unresolved"
    ),
    "Review: unresolved issues specify a next verification",
)
check(
    not any(r["public_amenity_absence_verified"] for r in tables["building_coverage"]),
    "Coverage: no absence of amenities was inferred from missing records",
)
check(
    all(
        not b["visit_goal_candidate"]
        for b in tables["buildings"]
        if b["physical_type"]
        in {
            "complex",
            "connector",
            "outdoor_site",
            "outdoor_practice_area",
            "demolished_site",
        }
    ),
    "Visit scope: complexes, connectors, outdoor and demolished sites are excluded",
)
for name in ("buildings", "amenities"):
    check(
        all((r["latitude"] is None) == (r["longitude"] is None) for r in tables[name]),
        f"{name}: coordinates are paired",
    )
    check(
        all(
            math.isfinite(r["latitude"])
            and math.isfinite(r["longitude"])
            and 37.44 <= r["latitude"] <= 37.48
            and 126.93 <= r["longitude"] <= 126.98
            for r in tables[name]
            if r["latitude"] is not None
        ),
        f"{name}: all source/fallback points are finite and in Gwanak bounds",
    )
    check(
        all(
            r.get("coordinate_source_id") in sources and r.get("coordinate_role")
            for r in tables[name]
            if r["latitude"] is not None
        ),
        f"{name}: every coordinate has a source and role",
    )
baseline = json.loads((ROOT / "data/review_baseline.json").read_text())
check(
    {r["amenity_id"] for r in baseline["observations"]}
    == {r["old_amenity_id"] for r in tables["amenity_id_crosswalk"]},
    "ID migration: every previously referenced facility ID has an explicit crosswalk",
)
check(
    {r["issue_id"] for r in baseline["issues"]} <= issue_ids,
    "Review ledger: every original source-quality flag is retained",
)

for source in tables["sources"]:
    path = ROOT / source["path"]
    check(
        path.is_file()
        and hashlib.sha256(path.read_bytes()).hexdigest() == source["sha256"],
        f"Source checksum: {source['source_id']}",
    )
    check(
        path.stat().st_size == source["bytes"], f"Source bytes: {source['source_id']}"
    )

for name, id_field in (
    ("buildings", "building_id"),
    ("amenities", "amenity_id"),
    ("places", "place_id"),
):
    fc = json.loads((OUT / (name + ".geojson")).read_text())
    lookup = {row[id_field]: row for row in tables[name]}
    check(fc["type"] == "FeatureCollection", f"{name}: valid GeoJSON collection")
    for f in fc["features"]:
        row = lookup[f["id"]]
        check(
            f["geometry"]["coordinates"] == [row["longitude"], row["latitude"]],
            f"{name}: GeoJSON matches row {f['id']}",
        )
        lon, lat = f["geometry"]["coordinates"]
        check(
            126.93 <= lon <= 126.98 and 37.44 <= lat <= 37.48,
            f"{name}: longitude/latitude order and Gwanak bounds {f['id']}",
        )

with duckdb.connect(str(ROOT / "data/snu.duckdb"), read_only=True) as db:
    for name, rows in tables.items():
        check(
            db.execute(f'SELECT count(*) FROM "{name}"').fetchone()[0] == len(rows),
            f"{name}: DuckDB and Parquet agree",
        )
        path = str(OUT / (name + ".parquet"))
        mismatches = db.execute(
            f'''SELECT count(*) FROM ((SELECT * FROM "{name}" EXCEPT ALL SELECT * FROM read_parquet(?))
            UNION ALL (SELECT * FROM read_parquet(?) EXCEPT ALL SELECT * FROM "{name}"))''',
            [path, path],
        ).fetchone()[0]
        check(mismatches == 0, f"{name}: all DuckDB values agree with Parquet")
    check(
        db.sql("SELECT count(*) FROM visit_checklist").fetchone()[0]
        == sum(b["visit_goal_candidate"] for b in tables["buildings"]),
        "Visit checklist has one row per included building",
    )
    check(
        not db.sql(
            "SELECT amenity_id,field FROM claims GROUP BY 1,2 HAVING count(*) FILTER(WHERE selected) <> 1"
        ).fetchall(),
        "Claims: exactly one selected source per selected field",
    )

result = dict(
    status="passed",
    checks=len(checks),
    tables={k: len(v) for k, v in tables.items()},
    source_checksum_checks=len(tables["sources"]),
)
(OUT / "validation.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2) + "\n"
)
print(json.dumps(result, ensure_ascii=False, indent=2))
