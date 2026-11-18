"""Find Google Places photos for spots that have no SNU map photo.

Usage:
    GOOGLE_MAPS_API_KEY=... uv run python scripts/collect_google_photos.py

Results go to data/google_places.json, keyed by spot id. Spots already in the
cache are not queried again; delete an entry to query it again. To reject a bad
match by hand, set its "status" to "rejected" and add a "reason".
Thumbnails go to web/public/photos/ with the other photos.
"""

import hashlib
import json
import math
import os
import re
import sys

import duckdb
import httpx

from export_web_data import (
    GOOGLE_CACHE,
    ROOT,
    has_thumbnails,
    load_places,
    snu_spot_photos,
    write_thumbnails,
)

SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
FIELD_MASK = "places.id,places.displayName,places.location,places.photos,places.primaryType"
CAMPUS = {
    "rectangle": {
        "low": {"latitude": 37.443, "longitude": 126.940},
        "high": {"latitude": 37.474, "longitude": 126.968},
    }
}
MAX_DISTANCE_M = 150
# Rooms inside buildings. Google lists the building, not the room.
ROOM_CATEGORIES = {"computer_room", "lounge"}
ROOM_WORDS = re.compile(r"자판기|세미나실|휴게실|무용실|탁구장|복싱장|태권도장|웨이트트레이닝장|GX룸|\d+호")
# Places of these types are buildings or institutions, not a shop or room in them.
BUILDING_TYPES = {
    "university",
    "school",
    "secondary_school",
    "primary_school",
    "educational_institution",
    "research_institute",
    "lodging",
    "dormitory",
    "apartment_building",
    "parking",
    "corporate_office",
    "government_office",
}
# Words that say nothing about which place it is.
STOP_WORDS = {
    "서울대",
    "서울대학교",
    "서울대점",
    "서울대학교점",
    "관악",
    "관악캠퍼스",
    "snu",
    "점",
    "본점",
    "카페",
    "cafe",
    "coffee",
    "편의점",
    "식당",
    "본관",
    "the",
    "by",
}
# Brand spellings that Google may use instead of the SNU map spelling.
ALIASES = {
    "메가커피": ["메가mgc커피", "megamgccoffee", "megacoffee"],
    "컴포즈커피": ["composecoffee"],
    "공차": ["gongcha"],
    "더벤티": ["theventi"],
    "세븐일레븐": ["7-eleven", "7eleven", "seveneleven"],
    "cu": ["씨유"],
    "gs25": ["지에스25"],
    "퀴즈노스": ["quiznos"],
    "롯데리아": ["lotteria"],
    "파스쿠치": ["pascucci", "파스쿠찌"],
    "머그": ["mug"],
    "mug": ["머그"],
    "카페드림": ["cafedream"],
    "나인온스": ["9ounce", "나인온스버거"],
    "나인온스버거": ["나인온스", "9ounce"],
    "블루포트": ["blueport"],
    "스누코스": ["snucos", "snuco"],
    "더랩": ["thelab"],
    "짐박스": ["gymbox"],
    "피트니스": ["휘트니스", "fitness"],
}
BRANDS = (set(ALIASES) - {"피트니스"}) | {"1847", "카페1847", "느티나무", "카페ing", "아이엔지", "더블에스"}


def normalise(text: str) -> str:
    return re.sub(r"[^0-9a-z가-힣-]", "", text.lower())


def tokens(name: str, building: str | None = None) -> list[str]:
    """Distinctive tokens of a spot name, without building numbers and generic words."""
    result = []
    for token in re.split(r"[^0-9a-zA-Z가-힣/-]+", name.lower()):
        token = token.strip("-/")
        if not token or token in STOP_WORDS:
            continue
        if re.fullmatch(r"[\d/-]+(동|동점|호|층)", token) or token == (building or "").lower():
            continue
        if len(token) > 2 and token.endswith("점"):
            token = token[:-1]
        if len(token) >= 2:
            result.append(token)
    return result


def token_in(token: str, target: str) -> bool:
    return any(normalise(v) in target for v in [token] + ALIASES.get(token, []) if normalise(v))


def name_matches(spot: dict, google_name: str) -> bool:
    """True if the Google name names the spot.

    For a chain store, the brand must appear. Otherwise every distinctive token of
    the Korean name must appear. English names are not used: their words are generic.
    """
    target = normalise(google_name)
    words = tokens(spot["ko"] or "", spot.get("n"))
    brands = [t for t in words if t in BRANDS]
    if brands:
        return any(token_in(t, target) for t in brands)
    return bool(words) and all(token_in(t, target) for t in words)


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dy = (lat2 - lat1) * 111_320
    dx = (lon2 - lon1) * 111_320 * math.cos(math.radians(lat1))
    return math.hypot(dx, dy)


def is_room(spot: dict) -> bool:
    return spot["c"] in ROOM_CATEGORIES or bool(ROOM_WORDS.search(spot["ko"] or ""))


def query_text(spot: dict) -> str:
    building = f" {spot['n']}동" if spot.get("n") else ""
    return f"{spot['ko']} 서울대학교{building}"


def search(client: httpx.Client, spot: dict, retry: bool = False) -> dict:
    query = f"{spot['ko']} 서울대" if retry else query_text(spot)
    response = client.post(
        SEARCH_URL,
        headers={"X-Goog-FieldMask": FIELD_MASK},
        json={
            "textQuery": query,
            "languageCode": "ko",
            "regionCode": "KR",
            "pageSize": 5,
            "locationRestriction": CAMPUS,
        },
    )
    if response.is_error:
        sys.exit(f"Text Search failed: HTTP {response.status_code}: {response.text[:600]}")
    candidates = []
    for place in response.json().get("places", []):
        location = place.get("location") or {}
        name = (place.get("displayName") or {}).get("text", "")
        candidates.append(
            {
                "place_id": place["id"],
                "name": name,
                "type": place.get("primaryType"),
                "distance_m": round(
                    distance_m(
                        spot["lat"], spot["lon"], location["latitude"], location["longitude"]
                    )
                ),
                "photos": place.get("photos") or [],
            }
        )

    def accepted(c: dict) -> bool:
        building_type = c["type"] in BUILDING_TYPES and spot["c"] != "library"
        return (
            c["distance_m"] <= MAX_DISTANCE_M
            and name_matches(spot, c["name"])
            and not building_type
            and bool(c["photos"])
        )

    match = min((c for c in candidates if accepted(c)), key=lambda c: c["distance_m"], default=None)
    if not match and not retry:
        broad = search(client, spot, retry=True)
        if broad["status"] == "matched":
            return broad
    entry: dict = {"query": query}
    if not match:
        entry["status"] = "no_match"
        entry["candidates"] = [
            {k: c[k] for k in ("name", "type", "distance_m")} | {"photos": len(c["photos"])}
            for c in candidates[:3]
        ]
        return entry
    photo = match["photos"][0]
    author = (photo.get("authorAttributions") or [{}])[0]
    entry |= {
        "status": "matched",
        "place_id": match["place_id"],
        "name": match["name"],
        "type": match["type"],
        "distance_m": match["distance_m"],
        "photo": photo["name"],
        "author": {"name": author.get("displayName"), "uri": author.get("uri")},
        "file": "g-" + hashlib.sha1(photo["name"].encode()).hexdigest()[:16],
    }
    return entry


def fetch_photo(client: httpx.Client, entry: dict) -> None:
    # skipHttpRedirect returns the image URL instead of a redirect, so the key header
    # never goes to the image host.
    response = client.get(
        f"https://places.googleapis.com/v1/{entry['photo']}/media",
        params={"maxWidthPx": 1200, "skipHttpRedirect": "true"},
    )
    response.raise_for_status()
    image = httpx.get(response.json()["photoUri"], follow_redirects=True, timeout=30)
    image.raise_for_status()
    write_thumbnails(entry["file"], image.content)


def main() -> None:
    key = os.environ.get("GOOGLE_MAPS_API_KEY")
    if not key:
        sys.exit("Set GOOGLE_MAPS_API_KEY.")
    db = duckdb.connect(str(ROOT / "data" / "snu.duckdb"), read_only=True)
    buildings, spots = load_places(db)
    building_photos = {b["photo"] for b in buildings if b["photo"]}
    snu = snu_spot_photos(spots, building_photos)
    cache = (
        json.loads(GOOGLE_CACHE.read_text(encoding="utf-8")) if GOOGLE_CACHE.is_file() else {}
    )

    def has_snu_photo(spot: dict) -> bool:
        url = snu.get(spot["id"])
        return bool(url) and has_thumbnails(url.rsplit("/", 1)[1].rsplit(".", 1)[0])

    todo = [
        s
        for s in spots
        if not has_snu_photo(s) and not is_room(s) and tokens(s["ko"] or "", s.get("n"))
    ]
    queries = photos = 0
    transport = httpx.HTTPTransport(retries=2)
    with httpx.Client(
        headers={"X-Goog-Api-Key": key}, transport=transport, timeout=30
    ) as client:
        for spot in todo:
            if spot["id"] not in cache:
                cache[spot["id"]] = search(client, spot)
                queries += 1
                entry = cache[spot["id"]]
                print(
                    f"{spot['id']} {spot['ko']} -> {entry['status']}"
                    + (f": {entry['name']} ({entry['distance_m']} m)" if "name" in entry else "")
                )
            entry = cache[spot["id"]]
            if entry["status"] == "matched" and not has_thumbnails(entry["file"]):
                fetch_photo(client, entry)
                photos += 1
            GOOGLE_CACHE.write_text(
                json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
    matched = sum(1 for s in todo if cache.get(s["id"], {}).get("status") == "matched")
    print(
        f"{len(todo)} spots without an SNU photo (rooms and unnamed spots skipped): {matched} matched; "
        f"{queries} text searches and {photos} photo downloads in this run"
    )


if __name__ == "__main__":
    main()
