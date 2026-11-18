"""Export checklist places and thumbnails for the web map.

Usage:
    uv run python scripts/export_web_data.py          # export places.json and photos
    uv run python scripts/export_web_data.py --check  # only update and validate translations

Each run adds missing entries to data/web_translations.json (with null values),
keeps filled entries, and reports entries that no place uses any more.
"""

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import duckdb
import httpx
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "web" / "src" / "data" / "places.json"
PHOTOS = ROOT / "web" / "public" / "photos"
TRANSLATIONS = ROOT / "data" / "web_translations.json"
GOOGLE_CACHE = ROOT / "data" / "google_places.json"
PHOTO_WIDTHS = (480, 768)
SNU_API = "https://map.snu.ac.kr/api"
SNU_HEADERS = {
    "User-Agent": "Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Referer": "https://map.snu.ac.kr/web/main.action",
}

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
HOURS_KEYS = ("wd", "sa", "su", "hn")
HOURS_VALUE = re.compile(
    r"^(Closed|24 hours|\d{2}:\d{2}–\d{2}:\d{2}(, \d{2}:\d{2}–\d{2}:\d{2})*)$"
)
DAY_KEYS = ("wd", "sa", "su")
RESULT_KEYS = {"wd", "sa", "su", "vac", "note"}


def rows(db: duckdb.DuckDBPyConnection, query: str) -> list[dict]:
    result = db.sql(query)
    return [dict(zip(result.columns, row)) for row in result.fetchall()]


def compact(record: dict) -> dict:
    return {k: v for k, v in record.items() if v not in (None, "", "unknown", {})}


def clean(text: str | None) -> str | None:
    return " ".join(text.split()) if text else text


def load_places(db: duckdb.DuckDBPyConnection) -> tuple[list[dict], list[dict]]:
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
           -- SNU confirms the Haedong center independently of the building inventory feed.
           or (b.building_id = 'gwanak:303' and latitude is not null and longitude is not null)
        """,
    )
    categories = ", ".join(f"'{c}'" for c in SPOT_CATEGORIES)
    spots = rows(
        db,
        f"""
        select amenity_id id, name_en en, name_ko ko, category c, building_number n, floor f,
               round(latitude, 6) lat, round(longitude, 6) lon, phone,
               weekday_hours_raw wd, saturday_hours_raw sa, sunday_holiday_hours_raw su,
               hours_notes hn, seats, operating_status st, website web,
               sources_json, facilities_text
        from amenities
        where record_scope = 'facility_record' and category in ({categories})
          and latitude is not null
        """,
    )
    for place in buildings + spots:
        place["en"] = clean(place["en"])
        place["ko"] = clean(place["ko"])
    return buildings, spots


# ---------- photos ----------


def thumbnail_paths(name: str) -> list[tuple[int, Path]]:
    return [(width, PHOTOS / f"{name}-{width}.webp") for width in PHOTO_WIDTHS]


def has_thumbnails(name: str) -> bool:
    return all(path.is_file() for _, path in thumbnail_paths(name))


def write_thumbnails(name: str, content: bytes) -> None:
    """Write the WebP thumbnails of one image. Shared with collect_google_photos.py."""
    PHOTOS.mkdir(parents=True, exist_ok=True)
    with Image.open(BytesIO(content)) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        for width, path in thumbnail_paths(name):
            height = round(image.height * width / image.width)
            thumbnail = image.resize((width, height), Image.Resampling.LANCZOS)
            output = path.with_suffix(".tmp")
            thumbnail.save(output, "WEBP", quality=78, method=6)
            output.replace(path)


def building_base(number: str | None) -> str | None:
    match = re.match(r"0*(\d+)", number or "")
    return match.group(1) if match else None


def snu_spot_photos(spots: list[dict], building_photos: set[str]) -> dict[str, str]:
    """Photo URL per spot id, from the cached SNU map facility records.

    Skips images that are a building's photo, bitmap scans and unnamed uploads, and
    images whose file name names another building than the facility record.
    """
    photos: dict[str, str] = {}
    for spot in spots:
        for source in json.loads(spot["sources_json"] or "[]"):
            if not source.startswith("map_amenity_"):
                continue
            path = RAW / f"{source}.json"
            if not path.is_file():
                continue
            record = json.loads(path.read_bytes().decode("euc-kr", "replace"))["amenities"]
            relative = record.get("prntmt_url") or ""
            url = SNU_API + relative
            file_name = (record.get("file_nm") or "").strip()
            if not relative.startswith(("/upload/building/", "/upload/default/")):
                continue
            if url in building_photos:
                continue
            if file_name.lower().endswith(".bmp") or file_name.lower().startswith("noname"):
                continue
            named = re.match(r"0*(\d+)(?:[-_]\d+)?[_-](?=\D)", file_name)
            source_building = re.search(r"관악 (\d+)", record.get("bd_nm") or "")
            if named and source_building and named.group(1) != source_building.group(1):
                continue
            photos[spot["id"]] = url
            break
    return photos


def export_snu_photos(places: list[dict]) -> None:
    """Download SNU photos that have no thumbnails yet. Replace each URL with its file name."""
    urls = sorted({place["photo"] for place in places if place.get("photo")})
    transport = httpx.HTTPTransport(retries=2)
    with httpx.Client(headers=SNU_HEADERS, transport=transport, timeout=30) as client:

        def export(url: str) -> str | None:
            name = Path(urlsplit(url).path).stem
            if not has_thumbnails(name):
                response = client.get(url, follow_redirects=True)
                if response.status_code in (404, 410):
                    print(f"Photo unavailable: {url}")
                    return None
                response.raise_for_status()
                write_thumbnails(name, response.content)
            return name

        with ThreadPoolExecutor(max_workers=6) as pool:
            names = dict(zip(urls, pool.map(export, urls), strict=True))

    for place in places:
        if place.get("photo"):
            place["photo"] = names.get(place["photo"])


def apply_google_photos(spots: list[dict]) -> int:
    """Use cached Google Places photos for spots that have no SNU photo."""
    if not GOOGLE_CACHE.is_file():
        return 0
    cache = json.loads(GOOGLE_CACHE.read_text(encoding="utf-8"))
    count = 0
    for spot in spots:
        entry = cache.get(spot["id"])
        if spot.get("photo") or not entry or entry.get("status") != "matched":
            continue
        if not has_thumbnails(entry["file"]):
            print(f"Google photo thumbnails missing for {spot['id']}; run collect_google_photos.py")
            continue
        author = entry.get("author") or {}
        spot["photo"] = entry["file"]
        spot["pa"] = author.get("name") or "Google user"
        spot["pu"] = author.get("uri")
        count += 1
    return count


# ---------- translations ----------


def name_context(place: dict, kind: str, building_en: dict[str, str]) -> str:
    if kind == "building":
        return f"building {place['n']}"
    parts = [place["c"].replace("_", " ")]
    if place.get("n"):
        en = building_en.get(place["n"])
        parts.append(f"building {place['n']}" + (f" ({en})" if en else ""))
    if place.get("f"):
        floor = place["f"]
        parts.append(floor.upper() if floor.upper().startswith("B") else f"{floor}F")
    facilities = clean(place.get("facilities_text"))
    if facilities:
        parts.append(
            "facilities: " + (facilities[:120] + "…" if len(facilities) > 120 else facilities)
        )
    return ", ".join(parts)


def hours_source(spot: dict) -> dict | None:
    source = {key: spot.get(key) or None for key in HOURS_KEYS}
    return source if any(source.values()) else None


def source_key(source: dict) -> tuple:
    return tuple(source.get(key) for key in HOURS_KEYS)


def validate_result(result: object, where: str) -> list[str]:
    if result is None:
        return []
    if not isinstance(result, dict):
        return [f"{where}: result must be an object or null"]
    errors = [f"{where}: unknown key {key!r}" for key in result if key not in RESULT_KEYS]

    def check_value(value: object, label: str) -> None:
        if not isinstance(value, str) or not HOURS_VALUE.match(value):
            errors.append(
                f"{where}: {label} = {value!r} does not match "
                "'Closed', '24 hours' or 'HH:MM–HH:MM[, HH:MM–HH:MM]' (en dash)"
            )
            return
        for hour, minute in re.findall(r"(\d{2}):(\d{2})", value):
            if int(hour) > 24 or int(minute) > 59:
                errors.append(f"{where}: {label} = {value!r} has an impossible time")

    for key in DAY_KEYS:
        if key in result:
            check_value(result[key], key)
    if "vac" in result:
        vac = result["vac"]
        if not isinstance(vac, dict) or not vac:
            errors.append(f"{where}: vac must be a non-empty object")
        else:
            for key, value in vac.items():
                if key not in DAY_KEYS:
                    errors.append(f"{where}: unknown vac key {key!r}")
                else:
                    check_value(value, f"vac.{key}")
    if "note" in result:
        note = result["note"]
        if not isinstance(note, str) or not note.strip():
            errors.append(f"{where}: note must be non-empty text")
        elif re.search(r"[가-힣]", note):
            errors.append(f"{where}: note contains Korean text")
    return errors


def prepare_translations(buildings: list[dict], spots: list[dict]) -> dict:
    """Add missing entries, validate filled ones and report stale ones."""
    data = (
        json.loads(TRANSLATIONS.read_text(encoding="utf-8"))
        if TRANSLATIONS.is_file()
        else {}
    )
    names: list[dict] = data.get("names", [])
    reviews: list[dict] = data.get("name_reviews", [])
    hours: list[dict] = data.get("hours", [])
    errors: list[str] = []

    building_en = {b["n"]: b["en"] for b in buildings if b.get("en")}
    needed_names: dict[str, list[str]] = {}
    for kind, places in (("building", buildings), ("spot", spots)):
        for place in places:
            if not place.get("en") and place.get("ko"):
                contexts = needed_names.setdefault(place["ko"], [])
                context = name_context(place, kind, building_en)
                if context not in contexts:
                    contexts.append(context)
    known = {entry.get("ko") for entry in names}
    for ko in sorted(set(needed_names) - known):
        names.append({"ko": ko, "context": " | ".join(needed_names[ko]), "en": None})
    for i, entry in enumerate(names):
        en = entry.get("en")
        if en is not None and (not isinstance(en, str) or not en.strip()):
            errors.append(f"names[{i}] ({entry.get('ko')}): en must be non-empty text or null")
        elif en and re.search(r"[가-힣]", en):
            errors.append(f"names[{i}] ({entry.get('ko')}): en contains Korean text")
    stale_names = [entry["ko"] for entry in names if entry.get("ko") not in needed_names]

    # Existing English names from the sources, reviewed and corrected where wrong.
    needed_reviews: dict[tuple, list[str]] = {}
    for kind, places in (("building", buildings), ("spot", spots)):
        for place in places:
            if place.get("en") and place.get("ko"):
                contexts = needed_reviews.setdefault((place["ko"], place["en"]), [])
                context = name_context(place, kind, building_en)
                if context not in contexts:
                    contexts.append(context)
    known_reviews = {(e.get("ko"), e.get("source_en")) for e in reviews}
    for ko, source_en in sorted(set(needed_reviews) - known_reviews):
        reviews.append(
            {
                "ko": ko,
                "source_en": source_en,
                "context": " | ".join(needed_reviews[(ko, source_en)]),
                "en": None,
            }
        )
    for i, entry in enumerate(reviews):
        en = entry.get("en")
        if en is not None and (not isinstance(en, str) or not en.strip()):
            errors.append(f"name_reviews[{i}] ({entry.get('ko')}): en must be non-empty text or null")
        elif en and re.search(r"[가-힣]", en):
            errors.append(f"name_reviews[{i}] ({entry.get('ko')}): en contains Korean text")
    stale_names += [
        f"{e.get('ko')} / {e.get('source_en')}"
        for e in reviews
        if (e.get("ko"), e.get("source_en")) not in needed_reviews
    ]

    needed_hours: dict[tuple, dict] = {}
    for spot in spots:
        source = hours_source(spot)
        if source:
            needed_hours.setdefault(source_key(source), source)
    known_hours = {source_key(entry.get("source") or {}) for entry in hours}
    for key in sorted(set(needed_hours) - known_hours, key=lambda k: [v or "" for v in k]):
        hours.append({"source": needed_hours[key], "result": None})
    for i, entry in enumerate(hours):
        errors += validate_result(entry.get("result"), f"hours[{i}]")
    stale_hours = [entry for entry in hours if source_key(entry["source"]) not in needed_hours]

    TRANSLATIONS.write_text(
        json.dumps(
            {"names": names, "name_reviews": reviews, "hours": hours}, ensure_ascii=False, indent=2
        ) + "\n",
        encoding="utf-8",
    )
    if stale_names or stale_hours:
        print(
            f"Stale translations (no place uses them; delete them by hand if unwanted): "
            f"{len(stale_names)} names, {len(stale_hours)} hours"
        )
        for ko in stale_names:
            print(f"  name: {ko}")
        for entry in stale_hours:
            print(f"  hours: {entry['source']}")
    if errors:
        print(f"{TRANSLATIONS.relative_to(ROOT)} has {len(errors)} invalid values:", file=sys.stderr)
        for error in errors:
            print(f"  {error}", file=sys.stderr)
        sys.exit(1)
    missing_names = sum(1 for e in names if e.get("ko") in needed_names and not e.get("en"))
    missing_reviews = sum(
        1 for e in reviews if (e.get("ko"), e.get("source_en")) in needed_reviews and not e.get("en")
    )
    missing_hours = sum(
        1 for e in hours if source_key(e["source"]) in needed_hours and e.get("result") is None
    )
    print(
        f"Translations: {len(needed_names) - missing_names}/{len(needed_names)} names and "
        f"{len(needed_hours) - missing_hours}/{len(needed_hours)} hours filled; "
        f"{missing_names} names and {missing_hours} hours missing "
        f"(raw Korean text is used for these); "
        f"{len(needed_reviews) - missing_reviews}/{len(needed_reviews)} English names reviewed"
    )
    return {
        "names": {e["ko"]: clean(e["en"]) for e in names if e.get("en")},
        "reviews": {(e["ko"], e["source_en"]): clean(e["en"]) for e in reviews if e.get("en")},
        "hours": {
            source_key(e["source"]): e["result"] for e in hours if e.get("result") is not None
        },
    }


def apply_translations(buildings: list[dict], spots: list[dict], translations: dict) -> None:
    for place in buildings + spots:
        reviewed = translations["reviews"].get((place.get("ko"), place.get("en")))
        if reviewed:
            place["en"] = reviewed
        elif not place.get("en") and place.get("ko") in translations["names"]:
            place["en"] = translations["names"][place["ko"]]
    for spot in spots:
        source = hours_source(spot)
        result = translations["hours"].get(source_key(source)) if source else None
        if result is None:
            continue
        for key in HOURS_KEYS:
            spot[key] = None
        for key in DAY_KEYS:
            spot[key] = result.get(key)
        spot["vac"] = result.get("vac")
        spot["note"] = result.get("note")


# ---------- main ----------


SPOT_FIELDS = (
    "id en ko c n f lat lon phone wd sa su vac note hn seats st web photo pa pu".split()
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--check",
        action="store_true",
        help="only add missing translation entries and validate the filled ones",
    )
    args = parser.parse_args()

    db = duckdb.connect(str(ROOT / "data" / "snu.duckdb"), read_only=True)
    buildings, spots = load_places(db)
    translations = prepare_translations(buildings, spots)
    if args.check:
        return

    building_photos = {b["photo"] for b in buildings if b["photo"]}
    snu_photos = snu_spot_photos(spots, building_photos)
    for spot in spots:
        spot["photo"] = snu_photos.get(spot["id"])
    export_snu_photos(buildings + spots)
    google = apply_google_photos(spots)
    apply_translations(buildings, spots, translations)

    data = {
        "buildings": [compact(r) for r in buildings],
        "spots": [compact({k: r.get(k) for k in SPOT_FIELDS}) for r in spots],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    snu = sum(1 for s in spots if s.get("photo") and not s.get("pa"))
    print(
        f"{len(buildings)} buildings, {len(spots)} spots -> {OUT.relative_to(ROOT)}; "
        f"spot photos: {snu} SNU, {google} Google, {len(spots) - snu - google} none"
    )


if __name__ == "__main__":
    main()
