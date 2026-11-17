"""Cache the independent inventory and coverage sources used in the review.

Successful responses are immutable in this snapshot. Failures remain in the manifest.
"""

from concurrent.futures import ThreadPoolExecutor
import json
import httpx
from collect import fetch, RAW

URLS = {
    "research_student_map": (
        "https://student.snu.ac.kr/wp-content/uploads/sites/361/2026/01/campusmap.pdf",
        ".pdf",
    ),
    "research_admission_map": (
        "https://admission.snu.ac.kr/webdata/admission/files/2020Fall_foreign_hap_eng.pdf",
        ".pdf",
    ),
    "research_science_facilities": "https://science.snu.ac.kr/campus-life/facility",
    "research_science_access": "https://physics.snu.ac.kr/boards/notice?bbsidx=15671&md=v",
    "research_dorm_summary": "https://www.snu.ac.kr/campuslife/facilities/dorm",
    "research_dorm_home": "https://snudorm.snu.ac.kr/",
    "research_network_inventory": "https://bcs.snu.ac.kr/bbs/board.php?bo_table=sub6_2&wr_id=822",
    "research_isrc_home": "https://isrc.snu.ac.kr/",
    "research_haec": "https://haec.snu.ac.kr/about",
    "research_sports_directions": "https://athletics.snu.ac.kr/about/directions",
    "research_lawn_parking": "https://health.snu.ac.kr/일반공지/?mod=document&uid=5751",
    "research_old_dorm_demolition": "https://www.snu.ac.kr/snunow/snu_story?bbsidx=75269&md=v",
    "research_physics_admin": "https://physics.snu.ac.kr/about/administration",
    "research_quantum_contact": "https://nextquantum.snu.ac.kr/contact-direction/",
    "research_pool_archive": "https://imbg.snu.ac.kr/category/board-203-GN-ZJ8xlqQC-20230922104837/?search_field=ALL&search_keyword=&var_page=5",
    "research_imbg_home": "https://imbg.snu.ac.kr/",
    "research_ivi": "https://www.ivi.int/contact-us/",
    "research_hoam": "https://www.hoam.ac.kr/",
    "research_naoe": "https://naoe.snu.ac.kr/about/facilities",
    "research_engineering": "https://eng.snu.ac.kr/about/overview/campus",
    "research_art": "https://art.snu.ac.kr/",
    "research_safety": "https://ieps.snu.ac.kr/",
    "research_library": "https://lib.snu.ac.kr/libraries/agricultural/",
}


def acquire(item):
    key, value = item
    url, suffix = value if isinstance(value, tuple) else (value, ".html")
    try:
        fetch(key, url, suffix)
    except (httpx.HTTPError, OSError) as e:
        print(key, type(e).__name__, flush=True)


if __name__ == "__main__":
    registry = RAW.parent / "research_sources.json"
    if registry.exists():
        URLS.update(
            {
                r["source_id"]: (r["url"], r["suffix"])
                for r in json.loads(registry.read_text())
            }
        )
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(acquire, URLS.items()))

    if (RAW.parent / "review_baseline.json").exists():
        from urllib.parse import quote
        from collect import decode_json

        baseline = json.loads((RAW.parent / "review_baseline.json").read_text())
        numbers = {
            b["building_number"]
            for b in baseline["buildings"]
            if b["amenity_count"] == 0
        }
        numbers.update(
            [
                "502",
                "503",
                "504",
                "919B",
                "919C",
                "919D",
                "946A",
                "946B",
                "16A",
                "16M",
                "58-1",
                "200A",
                "200B",
                "122A",
                "122B",
                "122C",
                "122D",
                "122E",
                "122F",
                "122G",
                "122H",
                "122I",
                "907",
                "909",
                "동",
            ]
        )

        def search(n):
            key = "research_map_search_" + n
            try:
                d = decode_json(
                    fetch(
                        key,
                        "https://map.snu.ac.kr/api/search.action?search_word="
                        + quote(n)
                        + "&lang_type=kor",
                        ".json",
                    )
                )
                return n, len(d.get("search_list", []))
            except (httpx.HTTPError, ValueError):
                return n, None

        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(search, sorted(numbers)))
        print("Inventory searches:", results)
