"""Collect current operator pages and dated operational notices."""

import json
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from collect import RAW, fetch

notices = {}
archive = "https://snuco.snu.ac.kr/category/board-200-GN-O988T4I3-20231030133932/"
for page in range(1, 16):
    key = "cooperative_notices" if page == 1 else f"cooperative_notices_{page}"
    soup = BeautifulSoup(
        fetch(
            key,
            archive
            if page == 1
            else archive + f"?var_page={page}&search_field=ALL&search_keyword=",
        ),
        "lxml",
    )
    dates = []
    for link in soup.select("a[onclick*='go_board_view']"):
        seq = re.search(r"go_board_view\('(\d+)'", link["onclick"])[1]
        container = link.parent.parent
        date = container.select_one(".date")
        date = date.get_text(strip=True) if date else None
        title = link.get_text(" ", strip=True)
        dates.append(date or "")
        if date and date >= "2025-01-01":
            notices[seq] = dict(
                notice_id=seq,
                title=title,
                publication_date=date,
                source_id=key,
                url=f"https://snuco.snu.ac.kr/{seq}/",
            )
            if re.search(
                "영업|운영|휴점|휴무|오픈|이전|공사|개점|폐점|리뉴얼|중단|시간", title
            ):
                fetch("cooperative_notice_" + seq, notices[seq]["url"])
    if dates and max(dates) < "2025-01-01":
        break
(RAW / "notice_index.json").write_text(
    json.dumps(list(notices.values()), ensure_ascii=False, indent=2) + "\n"
)
for seq in notices:
    fetch("cooperative_notice_view_" + seq, archive + f"?board_mode=VIEW&bid={seq}")

soup = BeautifulSoup((RAW / "sports_facilities.html").read_bytes(), "lxml")
urls = {
    urljoin("https://athletics.snu.ac.kr", a["href"])
    for a in soup.select("a[href]")
    if "mode=view&facility_idx=" in a["href"] or "court_type=" in a["href"]
}
for i, url in enumerate(sorted(urls)):
    fetch(f"sports_facility_{i:02d}", url)

print("Recent notices", len(notices), "sports detail pages", len(urls))
