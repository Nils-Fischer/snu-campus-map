"""Cache public notice images so image-only announcements remain available offline."""

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

from collect import RAW, fetch

assets = {}
for notice in json.loads((RAW / "notice_index.json").read_text()):
    path = RAW / f"cooperative_notice_view_{notice['notice_id']}.html"
    if not path.exists():
        continue
    content = BeautifulSoup(path.read_bytes(), "lxml").select_one(".board_view_content")
    if not content:
        continue
    for img in content.select("img[src]"):
        url = urljoin(notice["url"], img["src"])
        key = "notice_media_" + hashlib.sha256(url.encode()).hexdigest()[:16]
        item = assets.setdefault(
            key,
            dict(
                source_id=key,
                url=url,
                alt=img.get("alt"),
                notice_ids=[],
                path=f"data/raw/{key}.image",
            ),
        )
        item["notice_ids"].append(notice["notice_id"])


def acquire(item):
    try:
        fetch(item["source_id"], item["url"], ".image")
        item["download_status"] = "saved"
    except httpx.HTTPError as error:
        item["download_status"] = "failed"
        item["error"] = str(error)
    return item


with ThreadPoolExecutor(max_workers=3) as pool:
    result = list(pool.map(acquire, assets.values()))
(RAW / "notice_media_index.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2) + "\n"
)
print(
    "Notice images",
    len(result),
    "saved",
    sum(r["download_status"] == "saved" for r in result),
)
