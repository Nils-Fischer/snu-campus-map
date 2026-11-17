"""Build offline SNU tables from cached sources. No network access required."""

from __future__ import annotations

import csv
import hashlib
import json
import re
import unicodedata
from collections import defaultdict

import pyarrow as pa
import pyarrow.parquet as pq
import pymupdf
import duckdb
from bs4 import BeautifulSoup

from collect import RAW, ROOT, decode_json
import review_support

OUT = ROOT / "data/processed"
OUT.mkdir(parents=True, exist_ok=True)
manifest = json.loads((RAW / "manifest.json").read_text())
observations = []
source_records = []
issues = []
documents = []


def compact(value):
    return re.sub(r"\s+", " ", str(value or "")).strip() or None


def dumps(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def uid(value):
    return hashlib.sha256(value.encode()).hexdigest()[:16]


def load(key):
    return decode_json((RAW / f"{key}.json").read_bytes())


def soup(key):
    return BeautifulSoup((RAW / f"{key}.html").read_bytes(), "lxml")


def number(value):
    value = compact(value)
    return unicodedata.normalize("NFKC", value).upper() if value else None


def building_number(text):
    match = re.search(r"(?<![\d-])(\d{1,3}(?:-\d{1,2})?[A-C]?)\s*동", text or "", re.I)
    if not match:
        match = re.search(r"\b(\d{2,3}[A-C])\b", text or "", re.I)
    return number(match[1]) if match else None


def floor(text):
    text = compact(text) or ""
    explicit = []
    for m in re.finditer(
        r"(?:(지하|지상|B|BF)\s*)?(\d+(?:\.\d+)?)\s*층", text, re.IGNORECASE
    ):
        value = ("B" if m[1] in ("지하", "B", "BF") else "") + m[2]
        if value not in explicit:
            explicit.append(value)
    if len(explicit) > 1:
        return ",".join(explicit)
    multiple = re.search(r"(\d+)\s*([,~∼-])\s*(\d+)\s*층", text)
    if multiple:
        return multiple[1] + ("," if multiple[2] == "," else "-") + multiple[3]
    match = re.search(r"(?:(지하|지상|B|BF)\s*)?(\d+(?:\.\d+)?)\s*층", text, re.I)
    if not match:
        return "B1" if re.search(r"지하\s*$", text) else None
    return ("B" if match[1] in ("지하", "B", "BF") else "") + match[2]


def phone(text):
    match = re.search(r"(?:(?:02|031|070)-)?\d{3,4}-\d{4}", text or "")
    if not match:
        return None
    value = match[0]
    return "02-" + value if value.count("-") == 1 else value


def clean_name(text):
    text = re.sub(r"\(?\s*(?:(?:02|031|070)-)?\d{3,4}-\d{4}\s*\)?", "", text or "")
    return compact(text)


def category(code=None, text=""):
    codes = {
        "0": "aed",
        "1": "library",
        "2": "computer_room",
        "3": "support_center",
        "4": "restaurant",
        "6": "cafe",
        "7": "convenience_store",
        "9": "bank",
        "10": "atm",
        "11": "post_office",
        "13": "hospital",
        "14": "health",
        "15": "pharmacy",
        "17": "bookstore",
        "18": "gift_shop",
        "19": "stationery",
        "20": "accessibility_support",
        "23": "department_office",
        "24": "administrative_office",
        "45": "cigarette_bin",
        "46": "study_space",
        "47": "vegetarian_restaurant",
        "48": "construction_notice",
        "49": "parking",
        "50": "mobility_parking",
        "51": "bicycle_parking",
    }
    if str(code) in codes:
        return codes[str(code)]
    for pattern, name in [
        ("복사|인쇄", "copy_shop"),
        ("약국", "pharmacy"),
        ("체력|피트니스|헬스|체육|운동장|코트|탁구|풋살|무용|GX룸|농구", "sports"),
        (
            "카페|커피|스누코스|느티나무|파스쿠|퀴즈노스|주스|벤티|라운지|투썸|머그|mug|공차|파리바게트|1847|CAFE|블루포트|더베이크",
            "cafe",
        ),
        ("서점|교보", "bookstore"),
        ("편의점|매점|CU|GS25", "convenience_store"),
        ("플렉스|flex|기념품", "gift_shop"),
        ("세탁", "laundry"),
        ("여행", "travel_agency"),
        ("화방", "art_supply"),
        ("안경", "optician"),
        ("미용|이발", "hair_salon"),
        ("열쇠|도장", "key_stamp_shop"),
    ]:
        if re.search(pattern, text, re.I):
            return name
    return "other_service"


def observe(source, locator, name, cat, location=None, building=None, **fields):
    if not name:
        return
    campus = fields.pop(
        "campus", "yeongeon" if "연건" in (location or "") else "gwanak"
    )
    rec = dict(
        observation_id="obs_" + uid(source + ":" + locator),
        source_id=source,
        source_locator=locator,
        source_url=manifest[source]["url"],
        retrieved_at=manifest[source]["retrieved_at"],
        campus=campus,
        name_ko=clean_name(name),
        name_en=None,
        category=cat,
        building_number=number(building) or building_number(location),
        floor=floor(location),
        location_text=compact(location),
        phone=phone(name),
        longitude=None,
        latitude=None,
        weekday_hours_raw=None,
        saturday_hours_raw=None,
        sunday_holiday_hours_raw=None,
        hours_notes=None,
        facilities_text=None,
        menu_text=None,
        seats=None,
        access_notes=None,
        operating_status="unknown",
        status_verified_at=None,
        publication_date=None,
        effective_date=None,
        map_amenity_id=None,
        pdf_page=None,
        printed_page=None,
        raw_json=None,
    )
    rec.update(fields)
    for key in ("latitude", "longitude"):
        if rec[key] not in (None, ""):
            rec[key] = float(rec[key])
        else:
            rec[key] = None
    observations.append(rec)


def html_grid(table):
    grid = {}
    for ri, tr in enumerate(table.select("tr")):
        ci = 0
        for cell in tr.find_all(["td", "th"], recursive=False):
            while (ri, ci) in grid:
                ci += 1
            text = compact(cell.get_text(" ", strip=True))
            rs, cs = int(cell.get("rowspan", 1)), int(cell.get("colspan", 1))
            for r in range(ri, ri + rs):
                for c in range(ci, ci + cs):
                    grid[r, c] = text
            ci += cs
    width = max((c for _, c in grid), default=-1) + 1
    return [
        [grid.get((r, c)) for c in range(width)] for r in range(len(table.select("tr")))
    ]


def pdf_tables():
    doc = pymupdf.open(RAW / "graduate_guide_2026.pdf")
    tables, pages = [], []
    for pi, page in enumerate(doc):
        pages.append(
            dict(pdf_page=pi + 1, printed_page=pi - 5, text=page.get_text(sort=True))
        )
        if not 37 <= pi <= 81:
            continue
        for ti, table in enumerate(page.find_tables().tables):
            original = table.extract()
            # Recover text where missing rules/overlay graphics hid a table cell.
            xs = sorted(
                {round(v, 1) for cell in table.cells for v in (cell[0], cell[2])}
            )
            xs = [x for i, x in enumerate(xs) if i == 0 or x - xs[i - 1] > 0.6]
            rows = []
            for ri, row in enumerate(original):
                rects = [c for c in table.rows[ri].cells if c]
                y0, y1 = max(c[1] for c in rects), min(c[3] for c in rects)
                values = []
                for ci, value in enumerate(row):
                    if value is None and len(xs) == len(row) + 1:
                        xmid, ymid = (xs[ci] + xs[ci + 1]) / 2, (y0 + y1) / 2
                        owner = next(
                            (
                                cell
                                for cell in table.cells
                                if cell[0] < xmid < cell[2] and cell[1] < ymid < cell[3]
                            ),
                            None,
                        )
                        rect = owner or (xs[ci], y0, xs[ci + 1], y1)
                        value = (
                            page.get_text(clip=pymupdf.Rect(rect), sort=True).strip()
                            or None
                        )
                    values.append(compact(value))
                rows.append(values)
            tables.append(
                dict(
                    pdf_page=pi + 1,
                    printed_page=pi - 5,
                    table_index=ti,
                    rows=rows,
                    original_rows=original,
                )
            )
    (RAW / "guide_tables.json").write_text(
        json.dumps(tables, ensure_ascii=False, indent=2) + "\n"
    )
    (RAW / "guide_pages.json").write_text(
        json.dumps(pages, ensure_ascii=False, indent=2) + "\n"
    )
    return tables, pages


def source_table(source, table_index, rows, printed_page=None):
    for i, row in enumerate(rows):
        source_records.append(
            dict(
                source_record_id="row_"
                + uid(f"{source}:{printed_page}:{table_index}:{i}"),
                source_id=source,
                table_index=table_index,
                row_index=i,
                printed_page=printed_page,
                cells_json=dumps(row),
            )
        )


def extract_html():
    for key, cat in {
        "cooperative_cafes": "cafe",
        "cooperative_restaurants": "restaurant",
        "cooperative_stores": "convenience_store",
        "cooperative_gifts": "gift_shop",
        "cooperative_books": "bookstore",
        "cooperative_copy": "copy_shop",
        "cooperative_other": "other_service",
    }.items():
        for ti, table in enumerate(soup(key).select("table")):
            rows = html_grid(table)
            source_table(key, ti, rows)
            if ti > 0:
                continue  # Further tables contain prices, retained as source rows.
            for ri, row in enumerate(rows[2:], 2):
                if not row[0] or not row[1]:
                    continue
                if key == "cooperative_restaurants":
                    name, loc, fl, size, access, week, sat, sun = row
                    facilities, menu, tel = None, None, phone(name)
                    loc = loc + " " + fl
                elif key == "cooperative_cafes":
                    name, loc, size, menu, week, sat, sun = row
                    access, facilities, tel = None, None, phone(name)
                else:
                    name, loc, facilities, week, sat, sun, teltext = row
                    size, menu, access, tel = None, None, None, phone(teltext)
                seats = re.search(r"(\d+)\s*석", size or "")
                status = (
                    "closure_claim"
                    if re.search("공사로 휴점|휴점 중", week or "")
                    else "unknown"
                )
                observe(
                    key,
                    f"table:{ti}:row:{ri}",
                    name,
                    category(text=name) if cat == "other_service" else cat,
                    loc,
                    phone=tel,
                    seats=int(seats[1]) if seats else None,
                    menu_text=menu,
                    facilities_text=facilities or size,
                    weekday_hours_raw=week,
                    saturday_hours_raw=sat,
                    sunday_holiday_hours_raw=sun,
                    access_notes=access,
                    operating_status=status,
                    raw_json=dumps(row),
                )
    s = soup("snu_amenities")
    for i, group in enumerate(s.select(".ameneties-group")):
        title, loc = (
            group.select_one(".common-smalltitle"),
            group.select_one(".icon.map"),
        )
        if not title or not loc:
            continue
        name, location = title.get_text(" ", strip=True), loc.get_text(" ", strip=True)
        title_section = group.find_previous(class_="common-contitle")
        heading = title_section.get_text(" ", strip=True) if title_section else ""
        cat = "restaurant" if "식당" in heading else "other_service"
        inferred = category(text=name)
        if inferred != "other_service":
            cat = inferred
        tel = group.select_one("a[href^='tel:']")
        observe(
            "snu_amenities",
            f"group:{i}",
            name,
            cat,
            location,
            phone=phone(tel.get("href")) if tel else None,
            facilities_text=compact(group.get_text(" ", strip=True)),
            raw_json=dumps(dict(section=heading, text=group.get_text(" ", strip=True))),
        )
    # The bookstore is outside the repeated amenity groups.
    for i, loc in enumerate(s.select(".icon.map")):
        if loc.find_parent(class_="ameneties-group"):
            continue
        container = loc.parent
        observe(
            "snu_amenities",
            f"standalone_location:{i}",
            "교보문고 서울대점",
            "bookstore",
            loc.get_text(" ", strip=True),
            facilities_text=compact(container.get_text(" ", strip=True)),
        )


def extract_guide(tables, pages):
    source = "graduate_guide_2026"
    for table in tables:
        pp, ti, rows = table["printed_page"], table["table_index"], table["rows"]
        source_table(source, ti, rows, pp)
        if pp not in (53, 55, 56, 57, 58, 59, 60, 65, 66, 67, 68):
            continue
        for ri, row in enumerate(rows[1:], 1):
            locator = f"pdf:{pp + 6}:table:{ti}:row:{ri}"
            common = dict(pdf_page=pp + 6, printed_page=pp, raw_json=dumps(row))
            if pp == 68:
                if not row[0]:
                    continue
                for ci, cat in ((1, "bank"), (2, "atm")):
                    matches = list(
                        re.finditer(
                            r"(?<![\d-])(\d{1,3}(?:-\d+)?[A-C]?)\s*동",
                            row[ci] or "",
                            re.I,
                        )
                    )
                    for mi, match in enumerate(matches):
                        segment = row[ci][
                            match.start() : matches[mi + 1].start()
                            if mi + 1 < len(matches)
                            else len(row[ci])
                        ]
                        observe(
                            source,
                            locator + f":column:{ci}:building:{match[1]}",
                            row[0] + (" ATM" if cat == "atm" else " 지점"),
                            "post_office" if "우체국" in row[0] and ci == 1 else cat,
                            segment,
                            building=match[1],
                            **common,
                        )
            elif pp == 53 and len(row) == 4 and row[1]:
                observe(
                    source,
                    locator,
                    row[0],
                    "copy_shop" if ti == 0 else "bookstore",
                    row[1],
                    phone=phone(row[3]),
                    hours_notes=row[2],
                    **common,
                )
            elif pp in (65, 66, 67) and len(row) == 4 and row[0] and row[1]:
                observe(
                    source,
                    locator,
                    row[0],
                    "sports",
                    row[1],
                    facilities_text=row[2],
                    access_notes=row[2],
                    hours_notes=row[3],
                    campus="yeongeon" if "의과대" in row[0] else "gwanak",
                    **common,
                )
            elif (
                len(row) == 7
                and ri >= 2
                and row[1]
                and row[2]
                and building_number(row[1] + " " + row[2])
            ):
                observe(
                    source,
                    locator,
                    row[0],
                    "restaurant",
                    row[1] + " " + row[2],
                    weekday_hours_raw=row[4],
                    saturday_hours_raw=row[5],
                    sunday_holiday_hours_raw=row[6],
                    access_notes=row[3],
                    **common,
                )
            elif (
                len(row) == 5
                and ri >= 2
                and row[0]
                and row[1]
                and building_number(row[1])
            ):
                cat = "cafe" if rows[0][0] == "카페명" else category(text=row[0])
                observe(
                    source,
                    locator,
                    row[0],
                    cat,
                    row[1],
                    weekday_hours_raw=row[2],
                    saturday_hours_raw=row[3],
                    sunday_holiday_hours_raw=row[4],
                    **common,
                )
    # Preserve narratives and library, study, sports and healthcare tables.
    for page in pages:
        if 32 <= page["printed_page"] <= 75:
            documents.append(
                dict(
                    document_id=f"guide_p{page['printed_page']}",
                    source_id=source,
                    title=f"Graduate guide printed page {page['printed_page']}",
                    pdf_page=page["pdf_page"],
                    printed_page=page["printed_page"],
                    text=page["text"],
                )
            )


def extract_map():
    cats = {}
    for row in load("map_categories")["rows"]:
        for c in [row] + row.get("sub_category", []):
            cats[str(c["convin_inst_knd_cd"])] = c
    buildings, places = {}, []
    nested = {}
    for row in load("map_buildings")["rows"]:
        n, seq = number(row["vil_dong_nm"]), row["inst_seq"]
        detail = load(f"map_building_{seq}").get("building", {})
        entry = dict(
            building_id=f"gwanak:{n}" if n else None,
            campus="gwanak",
            building_number=n,
            name_ko=row["inst_kor_nm"],
            name_en=row["inst_eng_nm"],
            latitude=float(row["lat_val"]) if row["lat_val"] else None,
            longitude=float(row["lon_val"]) if row["lon_val"] else None,
            inventory_status="official_map",
            visit_goal_candidate=bool(n),
            source_id=f"map_building_{seq}",
            source_building_id=str(seq),
            official_building_code=detail.get("bd_no"),
            address_ko=detail.get("addr"),
            address_en=detail.get("eng_addr"),
            phone=detail.get("telno"),
            website=detail.get("home_page_url"),
            description_ko=detail.get("inst_kor_desct"),
            description_en=detail.get("inst_eng_desct"),
            notices_ko=detail.get("noti_kor_ctnt"),
            photo_url=("https://map.snu.ac.kr/api" + detail["prntmt_url"])
            if detail.get("prntmt_url")
            else None,
            coordinate_role="source_building_point",
            physical_status="unknown",
            access_verified=False,
            footprint_available=False,
        )
        if n:
            buildings[n] = entry
        else:
            places.append(
                dict(
                    place_id=f"snu_place:{seq}",
                    **{k: v for k, v in entry.items() if k != "building_id"},
                )
            )
        for item in detail.get("amenities_list", []):
            nested[str(item["convin_inst_seq"])] = dict(
                item,
                vil_dong_nm=n,
                lat_val=row["lat_val"],
                lon_val=row["lon_val"],
                _parent_source=f"map_building_{seq}",
            )
    allrows = dict(nested)
    extras = []
    for path in sorted(RAW.glob("map_amenities_*.json")):
        data = load(path.stem)
        for row in data.get("rows", []):
            allrows[str(row["convin_inst_seq"])] = dict(row, _parent_source=path.stem)
        for key in (
            "disabledRestroomList",
            "carConfSectLineAllList",
            "carPassImpbSectLineAllList",
        ):
            for i, row in enumerate(data.get(key, [])):
                if not row:
                    continue
                extras.append(
                    dict(
                        source_id=path.stem,
                        layer=key,
                        source_locator=f"{key}:{i}",
                        raw_json=dumps(row),
                    )
                )
    # Detail discovery may find amenities beyond both category and building lists.
    for path in sorted(RAW.glob("map_amenity_*.json")):
        if path.stem.endswith("sample"):
            continue
        detail = load(path.stem).get("amenities", {})
        if detail:
            seq = str(detail["convin_inst_seq"])
            allrows.setdefault(seq, dict(detail, _parent_source=path.stem))
    for seq, row in sorted(allrows.items(), key=lambda x: int(x[0])):
        key = f"map_amenity_{seq}"
        detail = (
            load(key).get("amenities", {}) if (RAW / f"{key}.json").exists() else {}
        )
        if not detail:
            issue(
                "missing_detail_record",
                "snu_amenity:" + seq,
                "source_detail",
                {"source_id": key, "fallback_source_id": row["_parent_source"]},
            )
        src = key if detail else row["_parent_source"]
        r = {**row, **{k: v for k, v in detail.items() if v is not None and v != ""}}
        code = str(r["convin_inst_knd_cd"])
        cats.setdefault(
            code,
            dict(
                convin_inst_knd_cd=code,
                convin_inst_knd_kor_nm=r.get("convin_inst_knd_kor_nm"),
                convin_inst_knd_eng_nm=None,
            ),
        )
        n = number(r.get("vil_dong_nm"))
        observe(
            src,
            f"amenity:{seq}",
            r.get("convin_inst_kor_nm"),
            category(code, r.get("convin_inst_kor_nm", "")),
            r.get("bd_nm"),
            building=n,
            map_amenity_id=seq,
            name_en=compact(r.get("convin_inst_eng_nm")),
            floor=("B" + r["flr_cd"][2:].lstrip("0"))
            if str(r.get("flr_cd", "")).startswith("BF")
            else (r.get("flr_cd", "")[2:].lstrip("0") or None)
            if str(r.get("flr_cd", "")).startswith("FL")
            else floor(r.get("flr_nm")),
            phone=compact(r.get("telno")),
            latitude=r.get("lat_val"),
            longitude=r.get("lon_val"),
            hours_notes=compact(r.get("noti_kor_ctnt")),
            description_ko=compact(r.get("inst_kor_desct")),
            description_en=compact(r.get("inst_eng_desct")),
            website=compact(r.get("home_page_url")),
            room=compact(r.get("room_no")),
            source_time_list_json=dumps(r.get("time_list", [])),
            raw_json=dumps(
                {
                    k: v
                    for k, v in r.items()
                    if k not in ("amenities_list", "event_list", "rows")
                }
            ),
        )
        for field, labels in [
            ("weekday_hours_raw", {"평일", "매일"}),
            ("saturday_hours_raw", {"토요일", "주말", "매일"}),
            ("sunday_holiday_hours_raw", {"일요일", "주말", "매일"}),
        ]:
            slots = [
                t
                for t in r.get("time_list", [])
                if compact(t.get("utiliz_term_fg")) in labels
            ]
            specific = [t for t in slots if compact(t.get("utiliz_term_fg")) != "매일"]
            if specific:
                slots = specific
            if slots:
                observations[-1][field] = "; ".join(
                    f"{compact(t['utiliz_term_fg'])} {t.get('fr_tm') or '?'}-{t.get('to_tm') or '?'}"
                    for t in slots
                )
    return buildings, places, list(cats.values()), extras


def extract_operator_pages():
    media_path = RAW / "notice_media_index.json"
    ocr_path = RAW / "notice_media_ocr.json"
    media_index = json.loads(media_path.read_text()) if media_path.exists() else []
    ocr_index = (
        {r["source_id"]: r for r in json.loads(ocr_path.read_text())}
        if ocr_path.exists()
        else {}
    )
    for i, link in enumerate(soup("sports_facilities").select("a[href]")):
        title = link.select_one(".eventinfo h2")
        if not title or "관리자" in title.get_text():
            continue
        name = title.get_text(" ", strip=True)
        text = link.get_text(" ", strip=True)
        group = re.search(r"시설분류\s*:\s*(.*?)\s*사용시간", text)
        hours = re.search(r"사용시간\s*:\s*(.*?)\s*최소 예약인원", text)
        location = group[1] if group else None
        observe(
            "sports_facilities",
            f"facility_link:{i}",
            name,
            "sports",
            location,
            hours_notes=hours[1] if hours else None,
            facilities_text=text,
            access_notes="mySNU reservation; minimum participants and booking restrictions in source",
            raw_json=dumps(dict(href=link["href"], text=text)),
        )
    notice_index = json.loads((RAW / "notice_index.json").read_text())
    for notice in notice_index:
        key = "cooperative_notice_view_" + notice["notice_id"]
        if not (RAW / (key + ".html")).exists():
            notice.update(
                body_text=None,
                body_source_id=None,
                building_numbers_json=dumps(
                    re.findall(r"(\d+(?:-\d+)?)동", notice["title"])
                ),
                requires_review=True,
            )
            continue
        page = soup(key)
        meta = page.select_one('meta[property="og:description"]')
        body = page.select_one(
            ".board-content, .board-view-content, .view-content, .board_view_content, .entry-content"
        )
        text = compact(body.get_text(" ", strip=True)) if body else None
        description = meta.get("content") if meta else None
        notice.update(
            body_text=text,
            description=description,
            body_source_id=key,
            body_url=manifest[key]["url"],
            building_numbers_json=dumps(
                re.findall(r"(\d+(?:-\d+)?)동", notice["title"])
            ),
            requires_review=True,
            media_json=dumps(
                [
                    dict(url=img.get("src"), alt=img.get("alt"))
                    for img in body.select("img")
                ]
                if body
                else []
            ),
        )
        notice["image_ocr_text"] = (
            "\n\n".join(
                ocr_index.get(m["source_id"], {}).get("text", "")
                for m in media_index
                if notice["notice_id"] in m["notice_ids"]
            )
            or None
        )
        notice["ocr_verified"] = False
        if notice["notice_id"] == "12729":
            observe(
                key,
                "opening_notice",
                "메가커피 해동학술문화관점",
                "cafe",
                "32-1동 해동학술문화관 1층",
                weekday_hours_raw="07:30~20:00",
                saturday_hours_raw="09:00~18:00",
                sunday_holiday_hours_raw="09:00~18:00",
                publication_date=notice["publication_date"],
                effective_date="2026-11-12",
                operating_status="opening_announced",
                facilities_text=text or description,
                raw_json=dumps(notice),
            )
    for key in [
        "sports_home",
        "sports_facilities",
        "health_access",
        "health_procedure",
        "health_schedule",
    ] + sorted(p.stem for p in RAW.glob("sports_facility_*.html")):
        page = soup(key)
        for ti, table in enumerate(page.select("table")):
            source_table(key, ti, html_grid(table))
        for node in page.select("script,style,nav,header,footer"):
            node.decompose()
        content = (
            page.select_one(
                "main, #contents, #content, .sub-content, .subContent, .content"
            )
            or page.body
        )
        documents.append(
            dict(
                document_id=key,
                source_id=key,
                title=page.title.get_text(" ", strip=True) if page.title else key,
                pdf_page=None,
                printed_page=None,
                text=content.get_text("\n", strip=True),
            )
        )
    # The guide explicitly locates the Gwanak health centre here; retain its clinic table.
    observe(
        "graduate_guide_2026",
        "pdf:75:health_centre",
        "보건진료소",
        "health",
        "학생회관(63동) 3층",
        phone="02-880-5338",
        pdf_page=75,
        printed_page=69,
        hours_notes="진료과별 시간표 및 임시 휴진 공지를 확인",
        access_notes="SNU members; appointment and clinic-specific conditions apply",
    )
    curations = json.loads((ROOT / "data/curation.json").read_text())
    for item in curations:
        fields = {
            k: v
            for k, v in item.items()
            if k
            not in (
                "source_id",
                "source_image_id",
                "source_notice_id",
                "review_method",
                "name_ko",
                "category",
                "location_text",
            )
        }
        observe(
            item["source_id"],
            "reviewed_notice_image:" + item["source_image_id"],
            item["name_ko"],
            item["category"],
            item["location_text"],
            identity_link_method="reviewed_source_crosswalk",
            extraction_method=item["review_method"],
            raw_json=dumps(item),
            **fields,
        )
    media = []
    for item in media_index:
        ocr = ocr_index.get(item["source_id"], {})
        media.append(
            dict(
                source_id=item["source_id"],
                url=item["url"],
                path=item["path"],
                notice_ids_json=dumps(item["notice_ids"]),
                alt=item.get("alt"),
                download_status=item["download_status"],
                ocr_text=ocr.get("text"),
                ocr_lines_json=dumps(ocr.get("lines", [])),
                ocr_method=ocr.get("method"),
                ocr_error=ocr.get("error"),
                ocr_verified=False,
                image_reviewed_for_selected_facts=any(
                    c["source_image_id"] == item["source_id"] for c in curations
                )
                or any(
                    r.get("source_image_id") == item["source_id"]
                    and r.get("review_status") == "selected_facts_visually_checked"
                    for r in review_support.REVIEW.get("notice_reviews", [])
                ),
            )
        )
    return notice_index, media


def name_key(value):
    value = unicodedata.normalize("NFKC", value or "").lower()
    value = re.sub(r"[^가-힣a-z0-9]", "", value)
    replacements = {
        "pascucci": "파스쿠찌",
        "파스쿠치": "파스쿠찌",
        "s라운지": "라운지스낵",
        "라운지스낵": "라운지스낵",
        "neutinamu": "느티나무",
        "flex63": "플렉스63",
        "카페113bysnu코스": "카페113",
        "카페113by스누코스": "카페113",
        "카페109by스누코스": "카페109",
        "카페137by스누코스": "카페137",
        "카페109bysnucos": "카페109",
        "카페137bysnucos": "카페137",
        "공대간이식당공간": "공간",
        "서울대점": "",
        "서울대학교": "",
    }
    for old, new in replacements.items():
        value = value.replace(old, new)
    return value


def source_rank(row):
    source = row["source_id"]
    if row.get("record_scope") in {
        "historical_room_reference",
        "historical_or_alternate_location_claim",
        "historical_listing",
    }:
        return 35
    if source.startswith("research_"):
        return 95 if source != "research_space_inventory" else 35
    if source.startswith("cooperative_notice_"):
        return 100
    if source in ("sports_facilities", "health_schedule"):
        return 90
    if source.startswith("cooperative_"):
        return 80
    if source == "snu_amenities":
        return 70
    if source == "graduate_guide_2026":
        return 60
    return 40


def compatible(a, b):
    if a == b:
        return True
    return (
        {a, b} <= {"cafe", "restaurant", "vegetarian_restaurant"}
        or {a, b} <= {"bookstore", "gift_shop", "stationery"}
        or {a, b} <= {"hospital", "health"}
    )


def identity_score(a, b):
    if (
        a["campus"] != b["campus"]
        or not a["building_number"]
        or a["building_number"] != b["building_number"]
    ):
        return False
    if not compatible(a["category"], b["category"]):
        return False
    if (
        all(re.fullmatch(r"B?\d+", o["floor"] or "") for o in (a, b))
        and a["floor"] != b["floor"]
    ):
        return False
    if a.get("record_scope") != b.get("record_scope") and "aggregate_listing" in {
        a.get("record_scope"),
        b.get("record_scope"),
    }:
        return False
    if a.get("room") and b.get("room") and a["room"] != b["room"]:
        return False
    x, y = name_key(a["name_ko"]), name_key(b["name_ko"])
    same_category = a["category"] == b["category"]
    if x == y:
        return 400 + int(same_category) * 20
    if a["category"] == b["category"] and a["category"] in {
        "bank",
        "atm",
        "post_office",
    }:
        brands = ("농협", "신한", "우리", "국민", "우체국")
        if any(brand in x and brand in y for brand in brands):
            return 280
    # Specific name changes confirmed by operator/source comparisons.
    n = a["building_number"]
    aliases = {
        "109": ["느티나무자하연점", "카페109"],
        "113": ["느티나무동원관점", "카페113"],
        "137-1": ["137스누코스카페", "카페137", "카페스누코스"],
    }
    for nkey, names in aliases.items():
        if (
            n == nkey
            and a["category"] == b["category"] == "cafe"
            and all(any(name_key(alias) in z for alias in names) for z in (x, y))
        ):
            return 380
    if same_category and a["phone"] and b["phone"] and a["phone"] == b["phone"]:
        return 300
    # A cafe prefix and branch suffix are safe only when the full shorter name remains.
    if min(len(x), len(y)) >= 3 and (x in y or y in x):
        generic = {"카페", "식당", "편의점", "매점", "카페1847", "gs25", "cu"}
        if x not in generic and y not in generic:
            return 200 + int(same_category) * 20
    return False


def entity_match(a, b):
    score = identity_score(a, b)
    if score and a["floor"] and a["floor"] == b["floor"]:
        return score + 50
    return score


def issue(kind, entity_id, field, details):
    issues.append(
        dict(
            issue_id="issue_" + uid(f"{kind}:{entity_id}:{field}:{dumps(details)}"),
            issue_type=kind,
            entity_id=entity_id,
            field=field,
            details_json=dumps(details),
            resolution_status="unresolved",
        )
    )


def combine(buildings, places):
    groups = {}
    # Map IDs anchor entities. Keep distinct map IDs, even for apparent duplicates.
    for obs in observations:
        if obs["map_amenity_id"] or obs.get("identity_anchor_id"):
            key = (
                obs.get("identity_anchor_id") or "snu_amenity:" + obs["map_amenity_id"]
            )
            groups.setdefault(key, []).append(obs)
            obs.update(
                amenity_id=key,
                match_method=obs.get("identity_link_method", "source_map_id"),
            )
    for obs in sorted(
        (
            o
            for o in observations
            if not o["map_amenity_id"] and not o.get("identity_anchor_id")
        ),
        key=lambda o: (-source_rank(o), o["observation_id"]),
    ):
        # Every member must respect a concrete floor/room. A floorless listing
        # must not bridge two otherwise distinct outlets through a shared phone.
        scores = {}
        for key, rows in groups.items():
            if any(
                obs["floor"]
                and r["floor"]
                and re.fullmatch(r"B?\d+", obs["floor"])
                and re.fullmatch(r"B?\d+", r["floor"])
                and obs["floor"] != r["floor"]
                for r in rows
            ):
                scores[key] = 0
            elif any(
                obs.get("room") and r.get("room") and obs["room"] != r["room"]
                for r in rows
            ):
                scores[key] = 0
            else:
                scores[key] = max(entity_match(obs, r) for r in rows)
        top = max(scores.values(), default=0)
        candidates = [
            key for key, score in scores.items() if score == top and score > 0
        ]
        if len(candidates) == 1:
            key, method = candidates[0], "building_and_name_or_phone"
        else:
            key, method = (
                "venue:" + uid(obs["observation_id"]),
                "unmatched_source_record",
            )
            if candidates:
                issue("ambiguous_entity_match", key, "identity", candidates)
        obs.update(amenity_id=key, match_method=method)
        groups.setdefault(key, []).append(obs)
    amenities = []
    claims = []
    select_fields = [
        "name_ko",
        "name_en",
        "category",
        "building_number",
        "floor",
        "location_text",
        "phone",
        "weekday_hours_raw",
        "saturday_hours_raw",
        "sunday_holiday_hours_raw",
        "hours_notes",
        "facilities_text",
        "menu_text",
        "seats",
        "access_notes",
        "operating_status",
        "description_ko",
        "description_en",
        "website",
        "room",
        "source_time_list_json",
    ]
    for key, rows in groups.items():
        ordered = sorted(rows, key=lambda o: (-source_rank(o), o["observation_id"]))
        row = dict(
            amenity_id=key,
            campus=ordered[0]["campus"],
            source_count=len({o["source_id"] for o in rows}),
            observation_count=len(rows),
            names_ko_json=dumps(sorted({o["name_ko"] for o in rows if o["name_ko"]})),
            names_en_json=dumps(sorted({o["name_en"] for o in rows if o["name_en"]})),
            categories_json=dumps(sorted({o["category"] for o in rows})),
            sources_json=dumps(sorted({o["source_id"] for o in rows})),
            source_urls_json=dumps(sorted({o["source_url"] for o in rows})),
            verified_at=None,
            longitude=None,
            latitude=None,
            coordinate_source_id=None,
            coordinate_role=None,
            record_scope="aggregate_listing"
            if any(o.get("record_scope") == "aggregate_listing" for o in rows)
            else ordered[0].get("record_scope", "facility_record"),
        )
        for field in select_fields:
            choices = [
                o
                for o in ordered
                if o.get(field) is not None and o.get(field) != "unknown"
            ]
            eligible = [
                o
                for o in choices
                if not (field == "name_ko" and o.get("historical_name_claim"))
            ]
            winner = eligible[0] if eligible else choices[0] if choices else None
            row[field] = (
                winner[field]
                if winner
                else ("unknown" if field == "operating_status" else None)
            )
            row[field + "_source_id"] = winner["source_id"] if winner else None
            for o in choices:
                claims.append(
                    dict(
                        claim_id="claim_" + uid(o["observation_id"] + field),
                        amenity_id=key,
                        observation_id=o["observation_id"],
                        source_id=o["source_id"],
                        source_locator=o["source_locator"],
                        field=field,
                        value_json=dumps(o[field]),
                        selected=bool(
                            winner and winner["observation_id"] == o["observation_id"]
                        ),
                        retrieved_at=o["retrieved_at"],
                        publication_date=o["publication_date"],
                        effective_date=o["effective_date"],
                    )
                )
            values = {compact(o[field]) for o in choices}
            if field.endswith("_hours_raw"):
                values = {
                    re.sub(r"\s+", "", str(v))
                    .replace("~", "-")
                    .replace("∼", "-")
                    .replace("휴무", "closed")
                    .replace("휴관", "closed")
                    .replace("휴점", "closed")
                    for v in values
                }
                values = {
                    re.sub(r"^(?:평일|토요일|일요일|주말|매일)", "", v) for v in values
                }
                values = {re.sub(r"(?<!\d)(\d):", r"0\1:", v) for v in values}
                # Punctuation and repeated day labels do not change intervals.
                normalized = set()
                for v in values:
                    plain = re.sub(r"(평일|토요일|일요일|주말|매일)", "", v)
                    spans = re.findall(r"\d{2}:\d{2}-\d{2}:\d{2}", plain)
                    rest = re.sub(r"\d{2}:\d{2}-\d{2}:\d{2}", "", plain)
                    normalized.add(
                        "|".join(spans)
                        if spans and not re.sub(r"[;,\s]", "", rest)
                        else plain
                    )
                values = normalized
            if (
                field
                in (
                    "building_number",
                    "floor",
                    "phone",
                    "weekday_hours_raw",
                    "saturday_hours_raw",
                    "sunday_holiday_hours_raw",
                )
                and len(values) > 1
            ):
                issue(
                    "conflicting_source_values",
                    key,
                    field,
                    [
                        {
                            "value": o[field],
                            "source_id": o["source_id"],
                            "observation_id": o["observation_id"],
                        }
                        for o in choices
                    ],
                )
        n = row["building_number"]
        if n and row["campus"] == "gwanak" and n not in buildings:
            buildings[n] = dict(
                building_id=f"gwanak:{n}",
                campus="gwanak",
                building_number=n,
                name_ko=None,
                name_en=None,
                latitude=None,
                longitude=None,
                inventory_status="reference_only",
                visit_goal_candidate=False,
                source_id=row["building_number_source_id"],
                source_building_id=None,
                official_building_code=None,
                address_ko=None,
                address_en=None,
                phone=None,
                website=None,
                description_ko=None,
                description_en=None,
                notices_ko=None,
                photo_url=None,
                coordinate_role=None,
                physical_status="unknown",
                access_verified=False,
                footprint_available=False,
            )
        row["building_id"] = f"{row['campus']}:{n}" if n else None
        valid_points = [
            o
            for o in rows
            if o["latitude"]
            and o["longitude"]
            and 37.44 <= o["latitude"] <= 37.48
            and 126.93 <= o["longitude"] <= 126.98
        ]
        if valid_points and row["campus"] == "gwanak":
            point = sorted(valid_points, key=lambda o: o["observation_id"])[0]
            row.update(
                latitude=point["latitude"],
                longitude=point["longitude"],
                coordinate_source_id=point["source_id"],
                coordinate_role="source_amenity_point",
            )
        elif n in buildings and row["campus"] == "gwanak":
            b = buildings[n]
            row.update(
                latitude=b["latitude"],
                longitude=b["longitude"],
                coordinate_source_id=b["source_id"],
                coordinate_role="building_point_fallback" if b["latitude"] else None,
            )
        if row["campus"] == "gwanak" and not row["latitude"]:
            issue(
                "missing_coordinates",
                key,
                "geometry",
                {"building_number": n, "name": row["name_ko"]},
            )
        if (
            re.search(
                r"\[정전안내\]|정전\s*(?:작업|안내)|공사.*안내|^Test$",
                row["name_ko"] or "",
                re.I,
            )
            and row["category"] != "construction_notice"
        ):
            issue("suspect_source_name", key, "name_ko", row["name_ko"])
        row["has_conflicts"] = any(
            i["entity_id"] == key and i["issue_type"] == "conflicting_source_values"
            for i in issues
        )
        row["needs_review"] = any(i["entity_id"] == key for i in issues)
        row["is_currently_open"] = None
        row["opening_hours_applicability"] = (
            "historical_after_closure_notice"
            if row["operating_status"] == "closure_announced"
            else "source_claim_not_live_verified"
        )
        amenities.append(row)
    # A facility point can locate a missing building reference, but cannot prove its footprint.
    for n, building in buildings.items():
        if building["inventory_status"] != "reference_only":
            continue
        candidates = [
            o
            for o in observations
            if o["campus"] == "gwanak"
            and o["building_number"] == n
            and o["map_amenity_id"]
            and o["latitude"]
            and o["longitude"]
        ]
        if candidates:
            point = sorted(candidates, key=lambda o: o["observation_id"])[0]
            building.update(
                latitude=point["latitude"],
                longitude=point["longitude"],
                coordinate_role="amenity_point_fallback",
                coordinate_source_id=point["source_id"],
            )
            raw = json.loads(point["raw_json"] or "{}")
            label = re.search(r"\[(.+)\]", raw.get("bd_nm") or "")
            building["name_ko"] = label[1] if label else None
            building["name_en"] = raw.get("bd_eng_nm")
    for row in amenities:
        b = buildings.get(row["building_number"]) if row["campus"] == "gwanak" else None
        if b and not row["latitude"] and b["latitude"]:
            row.update(
                latitude=b["latitude"],
                longitude=b["longitude"],
                coordinate_source_id=b.get("coordinate_source_id", b["source_id"]),
                coordinate_role="building_point_fallback",
            )
            issues[:] = [
                i
                for i in issues
                if not (
                    i["entity_id"] == row["amenity_id"]
                    and i["issue_type"] == "missing_coordinates"
                )
            ]
        if (
            not row["latitude"]
            and row["campus"] == "gwanak"
            and not row["building_number"]
        ):
            matches = [
                p
                for p in places
                if name_key(p["name_ko"]) == name_key(row["name_ko"])
                and p["latitude"]
                and p["longitude"]
            ]
            if len(matches) == 1:
                point = matches[0]
                row.update(
                    latitude=point["latitude"],
                    longitude=point["longitude"],
                    coordinate_source_id=point["source_id"],
                    coordinate_role="named_place_point",
                )
                issues[:] = [
                    i
                    for i in issues
                    if not (
                        i["entity_id"] == row["amenity_id"]
                        and i["issue_type"] == "missing_coordinates"
                    )
                ]
    # Keep unidentified duplicates visible; do not merge records by proximity alone.
    buckets = defaultdict(list)
    for row in amenities:
        if row["building_id"]:
            buckets[row["building_id"]].append(row)
    for rows in buckets.values():
        for i, a in enumerate(rows):
            for b in rows[i + 1 :]:
                if compatible(a["category"], b["category"]) and name_key(
                    a["name_ko"]
                ) == name_key(b["name_ko"]):
                    issue(
                        "possible_duplicate",
                        a["amenity_id"],
                        "identity",
                        {"other_amenity_id": b["amenity_id"], "name": a["name_ko"]},
                    )
    for b in buildings.values():
        if b["inventory_status"] == "reference_only":
            issue(
                "building_missing_from_inventory",
                b["building_id"],
                "identity",
                {"building_number": b["building_number"], "source_id": b["source_id"]},
            )
    for row in amenities:
        row["needs_review"] = any(i["entity_id"] == row["amenity_id"] for i in issues)
    return amenities, claims


def opening_hours():
    rows = []
    for o in observations:
        source_slots = json.loads(o.get("source_time_list_json") or "[]")
        for day, field in [
            ("weekday", "weekday_hours_raw"),
            ("saturday", "saturday_hours_raw"),
            ("sunday_or_holiday", "sunday_holiday_hours_raw"),
            ("unspecified", "hours_notes"),
        ]:
            if source_slots and day != "unspecified":
                continue
            raw = o.get(field)
            if not raw:
                continue
            text = re.sub(r"\s+", "", raw)
            intervals = re.findall(
                r"(\d{1,2}):(\d{2})\s*[-~∼–]\s*(\d{1,2}):(\d{2})", raw
            )
            state = "unknown"
            if "24시간" in text:
                state = "24_hours_claim"
            elif re.fullmatch(r"휴관|휴무|휴점", text):
                state = "closed_claim"
            elif "휴점중" in text or "공사로휴점" in text:
                state = "closure_claim"
            elif text == "무인":
                state = "unmanned_claim"
            elif intervals:
                state = "hours_claim"
            # Store intervals only for uncomplicated schedules. Conditions stay as text.
            simple = (
                bool(re.fullmatch(r"[\d\s:~∼–-]+", raw))
                and bool(intervals)
                and day != "unspecified"
            )
            parsed = (
                [
                    {"opens": f"{int(h):02}:{m}", "closes": f"{int(h2):02}:{m2}"}
                    for h, m, h2, m2 in intervals
                ]
                if simple
                else []
            )
            term_source = o["source_id"] in {
                "cooperative_cafes",
                "cooperative_restaurants",
                "cooperative_stores",
                "cooperative_gifts",
                "cooperative_copy",
            } or (
                o["source_id"] == "graduate_guide_2026"
                and 55 <= (o["printed_page"] or 0) <= 67
            )
            rows.append(
                dict(
                    hours_id="hours_" + uid(o["observation_id"] + day),
                    amenity_id=o["amenity_id"],
                    observation_id=o["observation_id"],
                    source_id=o["source_id"],
                    day_group=day,
                    raw_text=raw,
                    schedule_state=state,
                    intervals_json=dumps(parsed),
                    parse_status="simple_intervals" if simple else "raw_only",
                    season_scope="term_time_reference_with_possible_exceptions"
                    if term_source
                    else "unspecified",
                    timezone="Asia/Seoul",
                    effective_date=o["effective_date"],
                    verified_at=None,
                    service_scope="staffed_and_unmanned"
                    if re.search("유인|무인", raw)
                    else "meal_or_service_specific"
                    if re.search("한식당|이탈리안|브레이크|라스트", raw)
                    else "unspecified",
                    scope_notes="See raw text for all conditions; no condition is discarded.",
                )
            )
        for i, slot in enumerate(source_slots):
            label = compact(slot.get("utiliz_term_fg"))
            start, end = slot.get("fr_tm"), slot.get("to_tm")
            valid = bool(
                re.fullmatch(r"(?:[01]\d|2[0-4]):[0-5]\d", start or "")
            ) and bool(re.fullmatch(r"(?:[01]\d|2[0-4]):[0-5]\d", end or ""))
            interval = (
                [{"opens": start, "closes": end, "overnight": end <= start}]
                if valid
                else []
            )
            rows.append(
                dict(
                    hours_id="hours_" + uid(o["observation_id"] + f"map_slot:{i}"),
                    amenity_id=o["amenity_id"],
                    observation_id=o["observation_id"],
                    source_id=o["source_id"],
                    day_group={
                        "평일": "weekday",
                        "토요일": "saturday",
                        "주말": "weekend",
                        "일요일": "sunday",
                        "매일": "daily",
                        "Break": "break",
                    }.get(label, "unspecified"),
                    source_day_label=label,
                    raw_text=f"{label} {start}-{end}",
                    schedule_state="break_claim" if label == "Break" else "hours_claim",
                    intervals_json=dumps(interval),
                    parse_status="source_structured_interval" if valid else "raw_only",
                    season_scope="unspecified",
                    timezone="Asia/Seoul",
                    effective_date=o["effective_date"],
                    verified_at=None,
                )
            )
    return rows


def accessibility_rows(extras):
    rows = []
    for item in extras:
        if item["layer"] != "disabledRestroomList":
            continue
        raw = json.loads(item["raw_json"])
        n = number(raw.get("vil_dong_nm"))
        rows.append(
            dict(
                feature_id="access_" + uid(item["source_id"] + item["source_locator"]),
                source_id=item["source_id"],
                feature_type="accessible_restroom_building_reference",
                building_id="gwanak:" + n if n else None,
                building_number=n,
                name_ko=raw.get("inst_kor_nm"),
                latitude=float(raw["lat_val"]) if raw.get("lat_val") else None,
                longitude=float(raw["lon_val"]) if raw.get("lon_val") else None,
                coordinate_role="source_building_point",
                raw_json=item["raw_json"],
            )
        )
    return rows


def export(name, rows, schema=None):
    # Flat columns stay convenient in SQL, spreadsheets and browser data loaders.
    if rows and schema is None:
        keys = list(dict.fromkeys(k for row in rows for k in row))
        rows = [{k: row.get(k) for k in keys} for row in rows]
    table = (
        pa.Table.from_pylist(rows, schema=schema)
        if rows or schema
        else pa.table({"id": pa.array([], type=pa.string())})
    )
    meta = dict(table.schema.metadata or {})
    meta.update(
        {
            b"dataset": b"SNU Gwanak campus source snapshot",
            b"schema_version": b"1.1",
            b"notes": b"Source claims; live operating status and physical completeness are not verified.",
        }
    )
    table = table.replace_schema_metadata(meta)
    pq.write_table(table, OUT / (name + ".parquet"), compression="zstd")
    with (OUT / (name + ".csv")).open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=table.column_names)
        writer.writeheader()
        writer.writerows(table.to_pylist())
    return dict(
        table=name,
        rows=table.num_rows,
        columns=table.num_columns,
        parquet_bytes=(OUT / (name + ".parquet")).stat().st_size,
        schema=[
            dict(name=f.name, type=str(f.type), nullable=f.nullable)
            for f in table.schema
        ],
    )


def geojson(name, rows, id_field):
    features = []
    for row in rows:
        lon, lat = row.get("longitude"), row.get("latitude")
        if (
            lon is None
            or lat is None
            or not (126.93 <= lon <= 126.98 and 37.44 <= lat <= 37.48)
        ):
            continue
        fields = (
            id_field,
            "name_ko",
            "name_en",
            "building_number",
            "building_id",
            "category",
            "floor",
            "coordinate_role",
            "inventory_status",
            "has_conflicts",
            "needs_review",
            "visit_goal_candidate",
        )
        features.append(
            dict(
                type="Feature",
                id=row[id_field],
                geometry=dict(type="Point", coordinates=[lon, lat]),
                properties={k: row.get(k) for k in fields if k in row},
            )
        )
    (OUT / (name + ".geojson")).write_text(
        json.dumps(
            dict(type="FeatureCollection", features=features), ensure_ascii=False
        )
        + "\n"
    )
    return len(features)


def main():
    tables, pages = pdf_tables()
    buildings, places, categories, extras = extract_map()
    extract_html()
    extract_guide(tables, pages)
    notices, media = extract_operator_pages()
    room_rows = review_support.enrich(
        buildings, observe, observations, source_table, html_grid, documents
    )
    review_support.prepare_observations(observations)
    amenities, claims = combine(buildings, places)
    building_relations = review_support.apply_buildings(buildings, amenities, manifest)
    for b in buildings.values():
        if b["inventory_status"] == "reference_only" and not any(
            i["entity_id"] == b["building_id"]
            and i["issue_type"] == "building_missing_from_inventory"
            for i in issues
        ):
            issue(
                "building_missing_from_inventory",
                b["building_id"],
                "identity",
                {"building_number": b["building_number"], "source_id": b["source_id"]},
            )
    # A point supplied by the review must resolve the old placement flag, not erase it.
    amenity_crosswalk, resolutions = review_support.finish_review(
        buildings, amenities, observations, issues, manifest
    )
    building_coverage, coverage_checks = review_support.coverage(
        buildings, amenities, observations, room_rows, manifest
    )
    hours = opening_hours()
    # Other-campus claims remain available but cannot enter the Gwanak visit goal.
    gw = [a for a in amenities if a["campus"] == "gwanak"]
    data = {
        "buildings": sorted(
            buildings.values(),
            key=lambda r: tuple(
                int(p) if p.isdigit() else p
                for p in re.split(r"(\d+)", r["building_number"])
            ),
        ),
        "amenities": gw,
        "other_campus_amenities": [a for a in amenities if a["campus"] != "gwanak"],
        "observations": sorted(observations, key=lambda o: o["observation_id"]),
        "claims": claims,
        "opening_hours": hours,
        "places": places,
        "categories": [
            dict(
                category_code=str(c["convin_inst_knd_cd"]),
                name_ko=c.get("convin_inst_knd_kor_nm"),
                name_en=c.get("convin_inst_knd_eng_nm"),
            )
            for c in categories
        ],
        "sources": list(manifest.values()),
        "source_table_rows": source_records,
        "documents": documents,
        "notices": notices,
        "notice_media": media,
        "map_extra_features": extras,
        "accessibility_buildings": accessibility_rows(extras),
        "quality_issues": issues,
        "resolution_register": resolutions,
        "building_coverage": building_coverage,
        "building_coverage_checks": coverage_checks,
        "building_relations": building_relations,
        "amenity_id_crosswalk": amenity_crosswalk,
        "historical_room_references": room_rows,
        "notice_reviews": review_support.REVIEW.get("notice_reviews", []),
        "facility_relations": review_support.facility_relations(amenities),
        "search_index_records": review_support.search_index_records(),
        "source_reviews": review_support.source_reviews(manifest),
    }
    stats = [export(name, rows) for name, rows in data.items()]
    visits_schema = pa.schema(
        [
            ("visit_id", pa.string()),
            ("building_id", pa.string()),
            ("visited_at", pa.timestamp("us", tz="Asia/Seoul")),
            ("visit_kind", pa.string()),
            ("notes", pa.string()),
        ]
    )
    stats.append(export("visits", [], visits_schema))
    geometry = {
        name: geojson(name, data[name], key)
        for name, key in [
            ("buildings", "building_id"),
            ("amenities", "amenity_id"),
            ("places", "place_id"),
        ]
    }
    summary = dict(
        schema_version="1.1",
        campus="gwanak",
        collection_date="2026-11-17",
        official_numbered_buildings=sum(
            b["inventory_status"] == "official_map" for b in buildings.values()
        ),
        reference_only_buildings=sum(
            b["inventory_status"] == "reference_only" for b in buildings.values()
        ),
        tables=stats,
        geojson_features=geometry,
        scope_notes=[
            "Source snapshot, not a guarantee of every physical structure or current opening hours.",
            "The visit goal is provisional: map entries for connectors, outdoor sites, complexes and demolished sites are excluded. Independent reference-only entries remain outside the goal.",
            "Other-campus amenities are separated. Observations, claims, and hours preserve both campuses.",
            "Coordinates are source points, not verified entrances. No building footprints were acquired.",
            "Empty visits table is a template; no visits were inferred.",
            "Source schedules preserve term, holiday and unmanned conditions in raw text; complex hours are not guessed.",
        ],
    )
    (OUT / "catalog.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n"
    )
    db_path = ROOT / "data/snu.duckdb"
    with duckdb.connect(str(db_path)) as db:
        for item in stats:
            table_name = item["table"]
            db.execute(
                f'CREATE OR REPLACE TABLE "{table_name}" AS SELECT * FROM read_parquet(?)',
                [str(OUT / (table_name + ".parquet"))],
            )
        db.execute(
            "CREATE OR REPLACE VIEW visit_checklist AS SELECT b.*, coalesce(v.visit_count,0) AS visit_count, v.last_visited_at FROM buildings b LEFT JOIN (SELECT building_id,count(*) AS visit_count,max(visited_at) AS last_visited_at FROM visits GROUP BY building_id) v USING(building_id) WHERE b.visit_goal_candidate"
        )
        db.execute(
            "CREATE OR REPLACE VIEW cafes AS SELECT * FROM amenities WHERE category = 'cafe'"
        )
        db.execute("CHECKPOINT")
    print(
        json.dumps(
            {
                "tables": {r["table"]: r["rows"] for r in stats},
                "geojson_features": geometry,
                "official_numbered_buildings": summary["official_numbered_buildings"],
                "reference_only_buildings": summary["reference_only_buildings"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
