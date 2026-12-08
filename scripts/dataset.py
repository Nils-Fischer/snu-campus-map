"""Check or format the campus datasets (data/places.json and data/utilities.json).

    uv run python scripts/dataset.py check    # exit 1 and list the problems, if any
    uv run python scripts/dataset.py format   # rewrite both files in canonical form

The dataset is maintained by hand. Every edit must pass `check`.
"""

import json
import math
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACES = ROOT / "data" / "places.json"
UTILITIES = ROOT / "data" / "utilities.json"
MAPBOX = ROOT / "data" / "mapbox_pois.json"
MAPBOX_UNLINKED = ROOT / "data" / "mapbox_unlinked.json"
PHOTOS = ROOT / "web" / "public" / "photos"

# Gwanak campus, with a margin.
LAT = (37.440, 37.475)
LON = (126.938, 126.966)

BUILDING_KEYS = [
    "id", "aka", "n", "parts", "ko", "en", "t", "lat", "lon", "phone", "photo", "mb", "naver", "naverSearch",
]
SPOT_KEYS = [
    "id", "aka", "n", "ko", "en", "c", "f", "lat", "lon", "phone", "web",
    "wd", "sa", "su", "vac", "note", "noteKo", "seats", "st", "photo", "pa", "pu", "mb", "naver", "naverSearch",
]
UTILITY_KEYS = ["id", "kind", "n", "ko", "en", "f", "lat", "lon", "wd", "sa", "su"]
UTILITY_KINDS = {"atm", "aed", "parking", "bicycle", "mobility", "restroom", "smoking"}
BUILDING_TYPES = {"building", "complex", "residential_building", "storage_building", "utility_building"}
CATEGORIES = {
    "cafe", "cafeteria", "restaurant", "study_space", "library", "lounge", "computer_room",
    "convenience_store", "bookstore", "stationery", "gift_shop", "sports",
    "optician", "florist", "art_supply", "retail", "bank", "post_office", "pharmacy",
    "health", "hospital", "copy_shop", "service", "support_center",
}
# Categories that can stand for the same outlet in two sources.
FAMILY = {
    "cafe": "food", "cafeteria": "food", "restaurant": "food", "convenience_store": "shop",
    "bookstore": "shop", "stationery": "shop", "gift_shop": "shop",
    "optician": "shop", "florist": "shop", "art_supply": "shop", "retail": "shop",
}
STATUSES = {"opening_announced", "reopening_announced", "historical_opening_announcement"}
# Mapbox icons and building marker classes for the kinds of places this dataset covers. Each such
# Mapbox point must be linked to a place (`mb`) or listed in mapbox_unlinked.json with a reason.
MAPBOX_KINDS = {
    "cafe", "restaurant", "restaurant-noodle", "restaurant-pizza", "restaurant-seafood",
    "fast-food", "bakery", "ice-cream", "bar", "beer", "convenience", "grocery", "shop",
    "library", "fitness-centre", "college", "museum", "art-gallery", "stadium",
    "dentist", "veterinary", "car-repair", "bank", "post", "pharmacy", "hospital",
}
MAPBOX_MARKER_CLASSES = {
    "education", "building", "place_like", "general", "sport_and_leisure", "commercial_services",
}

# Spots with similar names in one building that are separate places. Reviewed by hand.
DISTINCT = {
    frozenset(pair)
    for pair in [
        ("snu_amenity:42", "snu_amenity:588"),  # 학생회관식당 1F and B1: separate counters, hours
        ("snu_amenity:45", "snu_amenity:589"),  # 자하연식당 2F and 3F
        ("venue:b6b49261c32dde2c", "venue:657d00b859e3a7ae"),  # 301동 교수식당 1F and 식당 B1
        ("venue:4cf7f79c9607687b", "venue:1da8d027f7d751b4"),  # 71-1 gym rooms 101 and 301
        ("snu_amenity:69", "snu_amenity:70"),  # 교수회관 Korean 1F and Western 2F
        ("snu_amenity:823", "snu_amenity:824"),  # 공대 신양학술정보관: 1F open 24 hours, 2–4F not
        ("snu_amenity:57", "snu_amenity:58"),  # 호암교수회관 restaurants; one booking phone
        ("snu_amenity:101", "snu_amenity:817"),  # 900 residence shops; one office phone
    ]
}

TIME = r"([01]\d|2[0-3]):[0-5]\d"
SPAN = rf"{TIME}–({TIME}|24:00)"
HOURS = re.compile(rf"Closed|24 hours|{SPAN}(, {SPAN})*")
FLOOR = re.compile(r"B?\d+(, B?\d+)*")
PHONE = re.compile(r"0\d{1,2}-\d{3,4}-\d{4}(,\d{4}(/\d)?)*")
MAPBOX_LINK_M = 150
SPOT_TO_BUILDING_M = 400


def mapbox_ids(place: dict) -> list[int] | None:
    """Return the place's Mapbox IDs as a list, or None if the field is malformed."""
    if "mb" not in place:
        return []
    mb = place["mb"]
    if isinstance(mb, int) and not isinstance(mb, bool):
        return [mb]
    if (
        isinstance(mb, list)
        and len(mb) >= 2
        and all(isinstance(x, int) and not isinstance(x, bool) for x in mb)
        and len(set(mb)) == len(mb)
    ):
        return mb
    return None


def mapbox_covered(poi: dict) -> bool:
    return poi.get("maki") in MAPBOX_KINDS or (
        poi.get("maki") == "marker" and poi.get("class") in MAPBOX_MARKER_CLASSES
    )


def located(*places: dict) -> bool:
    """True if each place has numeric coordinates. The bounds check reports the others."""
    return all(isinstance(p.get(k), (int, float)) for p in places for k in ("lat", "lon"))


def metres(a: dict, b: dict) -> float:
    dy = (a["lat"] - b["lat"]) * 111_320
    dx = (a["lon"] - b["lon"]) * 111_320 * math.cos(math.radians(a["lat"]))
    return math.hypot(dx, dy)


def name_key(text: str | None) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    text = re.sub(r"\(.*?\)", "", text)
    text = re.sub(r"^the ", "", text)
    text = re.sub(r"[^a-z0-9가-힣]", "", text)
    for a, b in [("mug", "머그"), ("gran", "그랑"), ("cafe", "카페"), ("coffee", "커피"), ("서울대", "")]:
        text = text.replace(a, b)
    return re.sub(r"점$", "", text)


def same_name(a: dict, b: dict) -> bool:
    keys_a = {name_key(a.get(k)) for k in ("ko", "en")} - {""}
    keys_b = {name_key(b.get(k)) for k in ("ko", "en")} - {""}
    if keys_a & keys_b:
        return True
    # A name inside the other ("머그" in "머그인문대") counts only within one category.
    return a["c"] == b["c"] and any(
        min(len(x), len(y)) >= 2 and (x in y or y in x) for x in keys_a for y in keys_b
    )


def check(data: dict) -> list[str]:
    problems = []
    add = problems.append
    if set(data) != {"buildings", "spots"}:
        add(f"top level must be buildings and spots, not {sorted(data)}")
    buildings, spots = data["buildings"], data["spots"]
    pois = {p["id"]: p for p in json.loads(MAPBOX.read_text())}
    unlinked: dict[int, dict] = {}
    for entry in json.loads(MAPBOX_UNLINKED.read_text()):
        pid = entry.get("id")
        if not isinstance(pid, int) or isinstance(pid, bool):
            add(f"mapbox_unlinked.json: invalid id {pid!r}")
            continue
        if pid in unlinked:
            add(f"mapbox_unlinked.json: duplicate id {pid}")
            continue
        unlinked[pid] = entry

    ids: dict[str, str] = {}
    for place in buildings + spots:
        for pid in [place.get("id"), *place.get("aka", [])]:
            if pid in ids:
                add(f"{pid}: id used twice ({ids[pid]})")
            ids[pid] = place.get("id")

    numbers: dict[str, dict] = {}
    for b in buildings:
        where = b.get("id")
        for key in b:
            if key not in BUILDING_KEYS:
                add(f"{where}: unknown building field {key!r}")
        if not b.get("n") or b.get("id") != f"gwanak:{b.get('n')}":
            add(f"{where}: id must be gwanak:<number>")
        for n in [b.get("n"), *b.get("parts", [])]:
            if n in numbers:
                add(f"{where}: building number {n} also in {numbers[n]['id']}")
            numbers[n] = b
        if b.get("t") not in BUILDING_TYPES:
            add(f"{where}: building type {b.get('t')!r}")

    for s in spots:
        where = s.get("id")
        for key in s:
            if key not in SPOT_KEYS:
                add(f"{where}: unknown spot field {key!r}")
        if s.get("c") not in CATEGORIES:
            add(f"{where}: category {s.get('c')!r}")
        if s.get("n") and s["n"] not in numbers:
            add(f"{where}: building {s['n']} is not in buildings (add it, or add it to a building's parts)")
        elif s.get("n") and located(s, numbers[s["n"]]) and metres(s, numbers[s["n"]]) > SPOT_TO_BUILDING_M:
            add(f"{where}: {metres(s, numbers[s['n']]):.0f} m from building {s['n']}")
        if s.get("f") and not (isinstance(s["f"], str) and FLOOR.fullmatch(s["f"])):
            add(f"{where}: floor {s['f']!r}")
        for key in ("wd", "sa", "su"):
            if key in s and not (isinstance(s[key], str) and HOURS.fullmatch(s[key])):
                add(f"{where}: {key} hours {s[key]!r}")
        for key, value in (s.get("vac") or {}).items():
            if key not in ("wd", "sa", "su") or not (isinstance(value, str) and HOURS.fullmatch(value)):
                add(f"{where}: vacation hours {key}={value!r}")
        if s.get("st") and s["st"] not in STATUSES:
            add(f"{where}: status {s['st']!r}")
        for key in ("note", "noteKo"):
            if key in s and not (isinstance(s[key], str) and s[key] and s[key] == s[key].strip()):
                add(f"{where}: invalid {key} {s[key]!r}")
        if ("note" in s) != ("noteKo" in s):
            add(f"{where}: an hours note needs both note (English) and noteKo (Korean)")
        if ("pa" in s) != ("pu" in s) or ("pa" in s and "photo" not in s):
            add(f"{where}: photo author needs pa, pu and photo")

    for place in buildings + spots:
        where = place.get("id")
        if not (place.get("ko") or place.get("en")):
            add(f"{where}: no name")
        lat, lon = place.get("lat"), place.get("lon")
        if not (isinstance(lat, float) and LAT[0] < lat < LAT[1]):
            add(f"{where}: latitude {lat} is outside the campus")
        if not (isinstance(lon, float) and LON[0] < lon < LON[1]):
            add(f"{where}: longitude {lon} is outside the campus")
        if place.get("phone") and not (isinstance(place["phone"], str) and PHONE.fullmatch(place["phone"])):
            add(f"{where}: phone {place['phone']!r}")
        if "naver" in place and not (isinstance(place["naver"], str) and re.fullmatch(r"[1-9][0-9]*", place["naver"])):
            add(f"{where}: invalid Naver Maps place ID {place['naver']!r}")
        if "naverSearch" in place:
            query = place["naverSearch"]
            if not isinstance(query, str) or not query.strip() or query != query.strip():
                add(f"{where}: invalid Naver Maps search term {query!r}")
        if place.get("photo"):
            for width in (480, 768):
                if not (PHOTOS / f"{place['photo']}-{width}.webp").is_file():
                    add(f"{where}: no photo file {place['photo']}-{width}.webp")

    used = {p["photo"] for p in buildings + spots if p.get("photo")}
    for name in sorted({f.name.rsplit("-", 1)[0] for f in PHOTOS.glob("*.webp")} - used):
        add(f"photo {name} is not used by any place (delete web/public/photos/{name}-*.webp)")

    # Duplicates: one outlet must be one record.
    # Group by main building, so a wing (500A) is compared with its building (500).
    by_building: dict[str | None, list[dict]] = {}
    for s in spots:
        main = numbers[s["n"]]["n"] if s.get("n") in numbers else s.get("n")
        by_building.setdefault(main, []).append(s)
    for group in by_building.values():
        for i, a in enumerate(group):
            for b in group[i + 1 :]:
                related = FAMILY.get(a["c"], a["c"]) == FAMILY.get(b["c"], b["c"])
                same_phone = a["c"] == b["c"] and a.get("phone") and a.get("phone") == b.get("phone")
                if (
                    related
                    and (same_name(a, b) or same_phone)
                    and frozenset((a["id"], b["id"])) not in DISTINCT
                ):
                    add(f"{a['id']} and {b['id']}: duplicate? ({a.get('ko')} / {b.get('ko')})")

    # Mapbox links.
    linked: dict[int, str] = {}
    for place in buildings + spots:
        mbs = mapbox_ids(place)
        if mbs is None:
            add(f"{place['id']}: invalid mb field {place.get('mb')!r} (use an int or a list of 2+ unique ints)")
            continue
        for mb in mbs:
            if mb in linked:
                add(f"{place['id']}: Mapbox point {mb} is also linked to {linked[mb]}")
            linked[mb] = place["id"]
            if mb not in pois:
                add(f"{place['id']}: Mapbox point {mb} is not in mapbox_pois.json")
            elif located(place) and metres(place, pois[mb]) > MAPBOX_LINK_M:
                add(f"{place['id']}: {metres(place, pois[mb]):.0f} m from its Mapbox point {mb}")
    for pid, poi in pois.items():
        if mapbox_covered(poi) and pid not in linked and pid not in unlinked:
            add(
                f"Mapbox point {pid} ({poi['name']}, {poi['maki']}/{poi['class']}) "
                "is not linked and not in mapbox_unlinked.json"
            )
    for pid, entry in unlinked.items():
        if pid in linked:
            add(f"Mapbox point {pid} is linked and also in mapbox_unlinked.json")
        if pid not in pois:
            add(f"mapbox_unlinked.json: {pid} is not in mapbox_pois.json")
        if not entry.get("reason"):
            add(f"mapbox_unlinked.json: {pid} has no reason")
        if set(entry) - {"id", "reason", "hide"} or entry.get("hide", True) is not True:
            add(f"mapbox_unlinked.json: {pid} has fields other than id, reason and hide: true")
    return problems


def check_utilities(data: object) -> list[str]:
    if not isinstance(data, list):
        return ["data/utilities.json must contain an array"]

    problems = []
    ids = set()
    locations = set()
    for index, entry in enumerate(data, 1):
        where = f"utilities row {index}"
        if not isinstance(entry, dict):
            problems.append(f"{where}: expected a record")
            continue
        uid = entry.get("id")
        if not isinstance(uid, str) or not uid or uid != uid.strip():
            problems.append(f"{where}: invalid id {uid!r}")
        elif uid in ids:
            problems.append(f"{where}: duplicate id {uid}")
        else:
            where = uid
            ids.add(uid)
        for key in entry.keys() - set(UTILITY_KEYS):
            problems.append(f"{where}: unknown utility field {key!r}")
        kind = entry.get("kind")
        if not isinstance(kind, str) or kind not in UTILITY_KINDS:
            problems.append(f"{where}: unknown utility kind {kind!r}")
        for key in ("ko", "en"):
            name = entry.get(key)
            if not isinstance(name, str) or not name or name != name.strip():
                problems.append(f"{where}: invalid {key} name {name!r}")
        n = entry.get("n")
        if ("n" in entry or kind == "restroom") and (
            not isinstance(n, str) or not re.fullmatch(r"[0-9]+(?:-[0-9]+)?[A-Z]?", n)
        ):
            problems.append(f"{where}: invalid building number {n!r}")
        f = entry.get("f")
        if ("f" in entry or kind == "restroom") and (not isinstance(f, str) or not FLOOR.fullmatch(f)):
            problems.append(f"{where}: invalid floor {f!r}")
        for key, bounds in (("lat", LAT), ("lon", LON)):
            coordinate = entry.get(key)
            if not isinstance(coordinate, float) or not bounds[0] < coordinate < bounds[1]:
                problems.append(f"{where}: {key} {coordinate!r} is outside the campus")
        for key in ("wd", "sa", "su"):
            if key in entry and (
                kind != "atm" or not isinstance(entry[key], str) or not HOURS.fullmatch(entry[key])
            ):
                problems.append(f"{where}: invalid {key} hours {entry[key]!r}")
        if kind == "restroom":
            location = (kind, n)
        else:
            location = tuple(entry.get(key) for key in ("kind", "ko", "lat", "lon", "f"))
        if all(isinstance(value, (str, float, type(None))) for value in location):
            if location in locations:
                problems.append(f"{where}: duplicate utility location")
            locations.add(location)
    return problems


def ordered(record: dict, keys: list[str]) -> dict:
    out = {k: record[k] for k in keys if k in record}
    out.update({k: v for k, v in record.items() if k not in out})
    mb = out.get("mb")
    if isinstance(mb, list) and mb and all(isinstance(x, int) and not isinstance(x, bool) for x in mb):
        mbs = sorted(set(mb))
        out["mb"] = mbs[0] if len(mbs) == 1 else mbs
    return out


def number_key(record: dict) -> tuple:
    m = re.match(r"(\d+)(.*)", record.get("n") or "")
    return (int(m.group(1)), m.group(2)) if m else (10**9, ""), record["id"]


def block(records: list[dict], keys: list[str], sort_key=number_key) -> str:
    lines = ",\n".join(
        "  " + json.dumps(ordered(record, keys), ensure_ascii=False)
        for record in sorted(records, key=sort_key)
    )
    return "[\n" + lines + "\n]"


def canonical(data: dict) -> str:
    return (
        '{\n"buildings": ' + block(data["buildings"], BUILDING_KEYS)
        + ',\n"spots": ' + block(data["spots"], SPOT_KEYS) + "\n}\n"
    )


def canonical_utilities(data: list[dict]) -> str:
    return block(data, UTILITY_KEYS, lambda entry: (entry["kind"], number_key(entry))) + "\n"


def main() -> None:
    command = sys.argv[1] if len(sys.argv) > 1 else "check"
    text = PLACES.read_text()
    data = json.loads(text)
    utilities_text = UTILITIES.read_text()
    utilities = json.loads(utilities_text)
    utility_problems = check_utilities(utilities)
    if command == "format":
        if utility_problems:
            sys.exit("\n".join(utility_problems))
        PLACES.write_text(canonical(data))
        UTILITIES.write_text(canonical_utilities(utilities))
        return
    if command != "check":
        sys.exit(__doc__)
    problems = check(data) + utility_problems
    if text != canonical(data):
        problems.append("data/places.json is not in canonical form (run: scripts/dataset.py format)")
    if not utility_problems and utilities_text != canonical_utilities(utilities):
        problems.append("data/utilities.json is not in canonical form (run: scripts/dataset.py format)")
    for problem in problems:
        print(problem)
    counts = f"{len(data['buildings'])} buildings, {len(data['spots'])} spots"
    if problems:
        sys.exit(f"{len(problems)} problems ({counts})")
    linked_buildings = sum("mb" in b for b in data["buildings"])
    linked_spots = sum("mb" in s for s in data["spots"])
    print(f"OK: {counts}, {len(utilities)} utilities, {linked_buildings} buildings and {linked_spots} spots linked to Mapbox")


if __name__ == "__main__":
    main()
