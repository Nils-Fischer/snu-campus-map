"""Cache public SNU source responses with checksums and retrieval metadata."""

from __future__ import annotations

import hashlib
import json
import fcntl
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw"
MANIFEST = RAW / "manifest.json"
RAW.mkdir(parents=True, exist_ok=True)
sources = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
client = httpx.Client(
    headers={"User-Agent": "Mozilla/5.0"}, follow_redirects=True, timeout=60
)


def decode_json(data: bytes) -> dict:
    try:
        return json.loads(data)
    except UnicodeDecodeError:
        return json.loads(data.decode("cp949"))


def fetch(key: str, url: str, suffix: str = ".html") -> bytes:
    path = RAW / (key + suffix)
    if key in sources and path.exists() and sources[key]["status_code"] == 200:
        return path.read_bytes()
    response = client.get(url)
    path.write_bytes(response.content)
    metadata = {
        "source_id": key,
        "url": url,
        "resolved_url": str(response.url),
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "status_code": response.status_code,
        "content_type": response.headers.get("content-type"),
        "sha256": hashlib.sha256(response.content).hexdigest(),
        "bytes": len(response.content),
        "path": str(path.relative_to(ROOT)),
    }
    with (RAW / "manifest.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        current = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
        current[key] = metadata
        MANIFEST.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n")
        sources[key] = metadata
    print(key, response.status_code, len(response.content), flush=True)
    response.raise_for_status()
    return response.content


if __name__ == "__main__":
    for key, url in {
        "map_main": "https://map.snu.ac.kr/web/main.action",
        "map_core": "https://map.snu.ac.kr/resource/jslib/map/map_core.js",
        "map_daum_core": "https://map.snu.ac.kr/resource/jslib/map/daum_map_core.js",
        "snu_amenities": "https://www.snu.ac.kr/campuslife/facilities/amenities",
        "cooperative_home": "https://snuco.snu.ac.kr/",
        "cooperative_cafes": "https://snuco.snu.ac.kr/카페안내/",
        "cooperative_stores": "https://snuco.snu.ac.kr/편의점/",
        "cooperative_other": "https://snuco.snu.ac.kr/기타편의시설/",
        "mega_opening_notice": "https://snuco.snu.ac.kr/12729/",
        "sports_home": "https://athletics.snu.ac.kr/",
        "health_home": "https://health4u.snu.ac.kr/index.do",
    }.items():
        try:
            fetch(key, url)
        except httpx.HTTPError as error:
            print(key, type(error).__name__, flush=True)
    fetch(
        "graduate_guide_2026",
        "https://cst.snu.ac.kr/uploads/attachments/attachment-notice-078-01-5f6418e680.pdf",
        ".pdf",
    )
    for key, url in {
        "map_categories": "https://map.snu.ac.kr/api/amenities/category.action",
        "map_buildings": "https://map.snu.ac.kr/api/building.action?page=1&rows=1000",
        "map_class_locations": "https://map.snu.ac.kr/api/getClassLatLon.action",
        "map_search_all": "https://map.snu.ac.kr/api/search.action?search_word=&lang_type=kor",
    }.items():
        try:
            data = decode_json(fetch(key, url, ".json"))
            print(
                key,
                {
                    k: len(v) if isinstance(v, list) else v
                    for k, v in data.items()
                    if isinstance(v, list)
                    or k in ("records", "total", "page_info", "message")
                },
                flush=True,
            )
        except (httpx.HTTPError, ValueError) as error:
            print(key, type(error).__name__, flush=True)
    categories = decode_json((RAW / "map_categories.json").read_bytes())["rows"]
    codes = {str(c["convin_inst_knd_cd"]) for c in categories}
    codes.update(
        str(c["convin_inst_knd_cd"]) for row in categories for c in row["sub_category"]
    )
    for code in sorted(codes, key=int):
        data = decode_json(
            fetch(
                f"map_amenities_{code}",
                f"https://map.snu.ac.kr/api/amenities.action?convin_inst_knd_cd={code}&page=1&rows=2000",
                ".json",
            )
        )
        print(
            "category",
            code,
            "rows",
            len(data.get("rows", [])),
            "reported",
            data.get("records"),
            "extras",
            [
                (k, len(v))
                for k, v in data.items()
                if isinstance(v, list) and k != "rows"
            ],
            flush=True,
        )
    for key, slug in {
        "restaurants": "식당안내",
        "gifts": "기념품·문구점",
        "books": "서점",
        "copy": "복사실",
        "notices": "category/board-200-GN-O988T4I3-20231030133932",
    }.items():
        fetch("cooperative_" + key, "https://snuco.snu.ac.kr/" + slug + "/")
    for key, url in {
        "sports_facilities": "https://athletics.snu.ac.kr/facility/list",
        "health_schedule": "https://health4u.snu.ac.kr/medicalTreatment/PracticeSchedule/_/view.do",
        "health_access": "https://health4u.snu.ac.kr/operation/objectOfUtilizatio/_/view.do",
        "health_procedure": "https://health4u.snu.ac.kr/operation/useProcedure/_/view.do",
    }.items():
        fetch(key, url)
    # Building pages link amenities omitted from the top-level category menu.
    linked = {}
    for row in decode_json((RAW / "map_buildings.json").read_bytes())["rows"]:
        seq = row["inst_seq"]
        data = decode_json(
            fetch(
                f"map_building_{seq}",
                f"https://map.snu.ac.kr/api/building/{seq}.action?convinType=N",
                ".json",
            )
        )
        for amenity in data.get("building", {}).get("amenities_list", []):
            linked[str(amenity["convin_inst_seq"])] = amenity
    for code in codes:
        data = decode_json((RAW / f"map_amenities_{code}.json").read_bytes())
        for row in data.get("rows", []):
            if row.get("convin_inst_seq"):
                linked[str(row["convin_inst_seq"])] = row
    done = set()

    def get_amenity(seq):
        code = linked[seq]["convin_inst_knd_cd"]
        try:
            return decode_json(
                fetch(
                    f"map_amenity_{seq}",
                    f"https://map.snu.ac.kr/api/amenities/{seq}.action?convin_inst_knd_cd={code}",
                    ".json",
                )
            )
        except (httpx.HTTPError, ValueError) as error:
            print("amenity detail error", seq, str(error), flush=True)
            return {}

    with ThreadPoolExecutor(max_workers=3) as pool:
        while set(linked) - done:
            batch = sorted(set(linked) - done, key=int)
            for seq, data in zip(batch, pool.map(get_amenity, batch)):
                for row in data.get("amenities", {}).get("amenities_list", []):
                    if row.get("convin_inst_seq"):
                        linked.setdefault(str(row["convin_inst_seq"]), row)
                done.add(seq)
    print("Acquired detail records:", len(done), flush=True)
