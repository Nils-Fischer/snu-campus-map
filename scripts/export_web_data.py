"""Export checklist places and building thumbnails for the web map."""

import json
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import duckdb
import httpx
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "src" / "data" / "places.json"
PHOTOS = ROOT / "web" / "public" / "photos"
PHOTO_WIDTHS = (480, 768)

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


def export_photos(buildings: list[dict]) -> None:
    PHOTOS.mkdir(parents=True, exist_ok=True)
    headers = {
        "User-Agent": "Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Referer": "https://map.snu.ac.kr/web/main.action",
    }
    urls = sorted({building["photo"] for building in buildings if building["photo"]})
    transport = httpx.HTTPTransport(retries=2)
    with httpx.Client(headers=headers, transport=transport, timeout=30) as client:

        def export(url: str) -> str | None:
            name = Path(urlsplit(url).path).stem
            targets = [(width, PHOTOS / f"{name}-{width}.webp") for width in PHOTO_WIDTHS]
            if not all(path.is_file() for _, path in targets):
                response = client.get(url, follow_redirects=True)
                if response.status_code in (404, 410):
                    print(f"Photo unavailable: {url}")
                    return None
                response.raise_for_status()
                with Image.open(BytesIO(response.content)) as original:
                    image = ImageOps.exif_transpose(original).convert("RGB")
                    for width, path in targets:
                        height = round(image.height * width / image.width)
                        thumbnail = image.resize((width, height), Image.Resampling.LANCZOS)
                        output = path.with_suffix(".tmp")
                        thumbnail.save(output, "WEBP", quality=78, method=6)
                        output.replace(path)
            return name

        with ThreadPoolExecutor(max_workers=6) as pool:
            names = dict(zip(urls, pool.map(export, urls), strict=True))

    for building in buildings:
        building["photo"] = names.get(building["photo"])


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
    export_photos(buildings)
    data = {
        "buildings": [compact(r) for r in buildings],
        "spots": [compact(r) for r in spots],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(buildings)} buildings, {len(spots)} spots -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
