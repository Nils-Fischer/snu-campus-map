"""Export the checklist places for the web map to web/src/data/places.json."""

import json
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "src" / "data" / "places.json"

SPOT_CATEGORIES = (
    "cafe",
    "restaurant",
    "vegetarian_restaurant",
    "study_space",
    "library",
    "lounge",
    "computer_room",
    "convenience_store",
    "bookstore",
    "gift_shop",
    "stationery",
    "sports",
)


def rows(db: duckdb.DuckDBPyConnection, query: str) -> list[dict]:
    result = db.sql(query)
    return [dict(zip(result.columns, row)) for row in result.fetchall()]


def compact(record: dict) -> dict:
    return {k: v for k, v in record.items() if v not in (None, "", "unknown")}


def main() -> None:
    db = duckdb.connect(str(ROOT / "data" / "snu.duckdb"), read_only=True)
    buildings = rows(
        db,
        """
        select b.building_id id, building_number n, name_en en, name_ko ko,
               round(latitude, 6) lat, round(longitude, 6) lon, physical_type t,
               photo_url photo, phone,
               (select count(*) from amenities a
                 where a.building_id = b.building_id and record_scope = 'facility_record') ac
        from buildings b
        where visit_goal_candidate
        """,
    )
    categories = ", ".join(f"'{c}'" for c in SPOT_CATEGORIES)
    spots = rows(
        db,
        f"""
        select amenity_id id, name_en en, name_ko ko, category c, building_number n, floor f,
               round(latitude, 6) lat, round(longitude, 6) lon, phone,
               weekday_hours_raw wd, saturday_hours_raw sa, sunday_holiday_hours_raw su,
               hours_notes hn, seats, operating_status st, website web
        from amenities
        where record_scope = 'facility_record' and category in ({categories})
          and latitude is not null
        """,
    )
    data = {
        "buildings": [compact(r) for r in buildings],
        "spots": [compact(r) for r in spots],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(buildings)} buildings, {len(spots)} spots -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
