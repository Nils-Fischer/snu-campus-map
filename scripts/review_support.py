"""Evidence-backed enrichment and review. No network access during a build."""

import json
import re
from collections import defaultdict

from bs4 import BeautifulSoup
import pymupdf

from collect import ROOT, RAW, decode_json

BASELINE = json.loads((ROOT / "data/review_baseline.json").read_text())
REVIEW = json.loads((ROOT / "data/research_curation.json").read_text())


def text_page(key):
    p = RAW / (key + ".html")
    if not p.exists():
        return ""
    s = BeautifulSoup(p.read_bytes(), "lxml")
    for x in s.select("script,style,nav,header,footer"):
        x.decompose()
    return s.get_text(" ", strip=True)


def enrich(buildings, observe, observations, source_table, html_grid, documents):
    """Add explicit public rooms/services, retaining the exact source location."""
    for item in REVIEW["observations"]:
        fields = dict(item)
        src, locator, name, cat, loc = [
            fields.pop(k)
            for k in (
                "source_id",
                "source_locator",
                "name_ko",
                "category",
                "location_text",
            )
        ]
        observe(
            src,
            locator,
            name,
            cat,
            loc,
            extraction_method="reviewed_primary_source_text",
            **fields,
        )
    # The main sports list links court groups. Category pages enumerate actual
    # courts; a group summary must not be counted as another individual court.
    for path in sorted(RAW.glob("sports_facility_*.html")):
        s = BeautifulSoup(path.read_bytes(), "lxml")
        for i, link in enumerate(s.select("a[href]")):
            title = link.select_one(".eventinfo h2")
            if not title or "관리자" in title.get_text():
                continue
            name = title.get_text(" ", strip=True)
            if not (
                re.fullmatch(r"잔디코트 \d+", name)
                or re.search(r"(종합체육관 [ABC]코트|테니스코트 [ABC]코트)", name)
            ):
                continue
            text = link.get_text(" ", strip=True)
            group = re.search(r"시설분류\s*:\s*(.*?)\s*사용시간", text)
            hours = re.search(r"사용시간\s*:\s*(.*?)\s*최소 예약인원", text)
            loc = group[1] if group else None
            observe(
                path.stem,
                f"court_link:{i}",
                name,
                "sports",
                loc,
                hours_notes=hours[1] if hours else None,
                facilities_text=text,
                record_scope="individual_court",
                access_notes="mySNU reservation and participant restrictions in operator source.",
                raw_json=json.dumps(
                    {"href": link["href"], "text": text}, ensure_ascii=False
                ),
            )
    # Extract the college's actual facility table. A 2021 opening announcement is historical.
    s = BeautifulSoup((RAW / "research_science_facilities.html").read_bytes(), "lxml")
    for ti, table in enumerate(s.select("table")):
        rows = html_grid(table)
        source_table("research_science_facilities", ti, rows)
        for ri, cells in enumerate(rows[1:], 1):
            if len(cells) != 4 or not re.fullmatch(r"50[123]동", cells[0] or ""):
                continue
            b, loc, name, hours = cells
            cat = (
                "sports"
                if "체력" in name
                else "cafe"
                if "투썸" in name
                else "convenience_store"
                if "세븐" in name
                else "atm"
                if "ATM" in name
                else "administrative_office"
                if "경비실" in name
                else "other_service"
            )
            fields = {
                "hours_notes": hours,
                "raw_json": json.dumps(cells, ensure_ascii=False),
            }
            if "예정" in (hours or ""):
                fields.update(
                    operating_status="historical_opening_announcement",
                    effective_date="2021-07",
                    record_scope="historical_listing",
                )
            # These are explicit facility identities, not building-number aliases.
            if "투썸" in name:
                fields.update(
                    map_amenity_id="75",
                    phone="02-884-2385",
                    identity_link_method="reviewed_facility_crosswalk",
                )
            if "체력" in name:
                fields.update(
                    map_amenity_id="202",
                    identity_link_method="reviewed_facility_crosswalk",
                )
            observe(
                "research_science_facilities",
                f"table:{ti}:row:{ri}",
                name,
                cat,
                b + " " + loc,
                **fields,
            )
    # Public room schedule is a historical attachment to a 2021 notice. Only its
    # labelled room inventory section is used. It does not establish present access.
    doc = pymupdf.open(RAW / "research_space_inventory.bin")
    room_rows = []
    for pi in range(len(doc)):
        if pi < 99:
            continue
        for ti, table in enumerate(doc[pi].find_tables().tables):
            if table.col_count != 14:
                continue
            rows = table.extract()
            source_table("research_space_inventory", ti, rows, pi + 1)
            for ri, c in enumerate(rows):
                if c[0] != "관악":
                    continue
                room_rows.append(
                    dict(
                        source_id="research_space_inventory",
                        source_locator=f"pdf:{pi + 1}:table:{ti}:row:{ri}",
                        pdf_page=pi + 1,
                        building_number=c[1],
                        building_name=c[2],
                        building_code=c[3],
                        floor_code=c[4],
                        room=c[5],
                        name_ko=c[6],
                        area_m2_raw=c[7],
                        institution=c[9],
                        department=c[10],
                        use_type=c[11],
                        use_group=c[12],
                        use_detail=c[13],
                        currency="historical_2021_attachment; no current access verified",
                    )
                )
    # New source documents are searchable without the raw cache in the compact package.
    manifest = json.loads((RAW / "manifest.json").read_text())
    for key, src in manifest.items():
        if (
            not key.startswith("research_")
            or src["status_code"] != 200
            or not src["path"].endswith(".html")
        ):
            continue
        documents.append(
            dict(
                document_id=key,
                source_id=key,
                title=key,
                pdf_page=None,
                printed_page=None,
                text=text_page(key),
            )
        )
    return room_rows


def prepare_observations(observations):
    """Apply identity decisions to observations without rewriting original claims."""
    for o in observations:
        n = o["building_number"]
        o["record_scope"] = o.get("record_scope") or (
            "aggregate_listing"
            if o.get("floor") and re.search(r"[,~-]", o["floor"])
            else "facility_record"
        )
        if o["source_id"] == "sports_facilities" and o["name_ko"] in {
            "잔디 코트",
            "테니스코트(공대)",
            "종합체육관",
        }:
            o["record_scope"] = "aggregate_listing"
        if (
            o["category"] == "convenience_store"
            and o.get("phone") == "02-881-9241"
            and n in {"908", "916"}
        ):
            o.update(
                identity_anchor_id="venue:510e2df218a07e59",
                identity_link_method="reviewed_operator_branch_phone_and_location_crosswalk",
            )
        if o.get("map_amenity_id") == "874":
            o["category"] = "construction_notice"
            o["record_scope"] = "historical_notice"
            o["effective_date"] = "2024-12-21"
            o["operating_status"] = "historical_notice"
        if (
            o["source_id"] == "graduate_guide_2026"
            and n == "501"
            and o["category"] == "cafe"
            and "투썸" in o["name_ko"]
        ):
            o.update(
                map_amenity_id="75", identity_link_method="reviewed_facility_crosswalk"
            )
        if (
            o["source_id"] == "graduate_guide_2026"
            and n == "501"
            and "체력" in o["name_ko"]
        ):
            o.update(
                map_amenity_id="202", identity_link_method="reviewed_facility_crosswalk"
            )
        # Brand, branch phone and building-scoped operator evidence establish these
        # facility identities; this does not assert that 908 aliases 916 or 500A aliases 501.
        for rule in REVIEW["facility_crosswalks"]:
            if (
                o["source_id"] == rule["source_id"]
                and o["source_locator"] == rule["source_locator"]
            ):
                o.update(
                    map_amenity_id=rule["map_amenity_id"],
                    identity_link_method="reviewed_facility_crosswalk",
                )


def apply_buildings(buildings, amenities, manifest):
    relations = []
    for spec in REVIEW["buildings"]:
        n = spec["building_number"]
        if n not in buildings:
            # Same schema as reference-only rows made by the core builder.
            template = next(iter(buildings.values()))
            b = {k: None for k in template}
            b.update(
                building_id="gwanak:" + n,
                campus="gwanak",
                building_number=n,
                inventory_status="reference_only",
                visit_goal_candidate=False,
                source_id=spec["evidence_source_ids"][0],
                physical_status="unknown",
                access_verified=False,
                footprint_available=False,
            )
            buildings[n] = b
        b = buildings[n]
        for field in [
            "name_ko",
            "physical_type",
            "physical_status",
            "inventory_confidence",
            "inventory_reason",
            "purpose_notes",
            "access_notes",
            "parent_building_id",
            "identity_status",
        ]:
            if field in spec:
                b[field] = spec[field]
        b["inventory_evidence_json"] = json.dumps(
            spec["evidence_source_ids"], ensure_ascii=False
        )
        b["inventory_evidence_locators_json"] = json.dumps(
            spec.get("evidence_locators", []), ensure_ascii=False
        )
        for rel in spec.get("relations", []):
            relations.append(
                dict(
                    building_id=b["building_id"],
                    related_building_id="gwanak:" + rel["number"],
                    relation=rel["relation"],
                    merged=False,
                    confidence=spec["inventory_confidence"],
                    reason=spec["inventory_reason"],
                    source_ids_json=b["inventory_evidence_json"],
                )
            )
        point = spec.get("point_from_amenity")
        if point:
            a = next(
                (a for a in amenities if a["amenity_id"] == "snu_amenity:" + point),
                None,
            )
            if a and a["latitude"]:
                b.update(
                    latitude=a["latitude"],
                    longitude=a["longitude"],
                    coordinate_source_id=a["coordinate_source_id"],
                    coordinate_role="amenity_point_fallback",
                    coordinate_note="Approximate building/wing location from named source amenity; no entrance or footprint.",
                )
        if spec.get("point_from_search"):
            key, seq = spec["point_from_search"]
            r = next(
                r
                for r in decode_json((RAW / (key + ".json")).read_bytes())[
                    "search_list"
                ]
                if r["seq"] == seq
            )
            b.update(
                latitude=float(r["lat_val"]),
                longitude=float(r["lon_val"]),
                coordinate_source_id=key,
                coordinate_role="parking_point_fallback",
                coordinate_note="Named parking point; not a cafe point or entrance.",
            )
    for b in buildings.values():
        name = b["name_ko"] or ""
        if not b.get("physical_type"):
            kind = (
                "unresolved_reference"
                if not name
                else "connector"
                if "연결동" in name
                else "outdoor_practice_area"
                if "야외" in name
                else "storage_building"
                if re.search("창고|저장", name)
                else "residential_building"
                if re.search("아파트|생활관|기숙사|공관", name)
                else "utility_building"
                if re.search("파워플랜트|변전소|양수장|공장|수위실|관리실|보관소", name)
                else "building"
            )
            b.update(
                physical_type=kind,
                inventory_confidence="medium",
                inventory_reason="Type inferred from official map label; separate structure and present state not surveyed.",
                inventory_evidence_json=json.dumps([b["source_id"]]),
                identity_status="source_number_retained",
            )
        b.setdefault("coordinate_source_id", b["source_id"])
        if not b.get("coordinate_source_id") and b.get("latitude"):
            b["coordinate_source_id"] = b["source_id"]
        b["visit_goal_candidate"] = bool(
            b["inventory_status"] == "official_map"
            and b["latitude"]
            and b["physical_type"]
            not in {
                "connector",
                "outdoor_practice_area",
                "outdoor_site",
                "complex",
                "demolished_site",
                "unresolved_reference",
            }
            and b.get("physical_status") != "demolished"
        )
        b["visit_goal_basis"] = (
            "provisional_source_inventory; physical census and permission to enter are unverified"
        )
    # Reuse only a source-linked building/wing point. Unresolved references get no guess.
    for a in amenities:
        b = buildings.get(a["building_number"])
        if b and a["campus"] == "gwanak" and not a["latitude"] and b.get("latitude"):
            a.update(
                latitude=b["latitude"],
                longitude=b["longitude"],
                coordinate_source_id=b["coordinate_source_id"],
                coordinate_role="building_point_fallback",
            )
    # The official map names both tennis locations. These are court-area points.
    p = RAW / "research_map_search_테니스.json"
    if p.exists():
        points = {r["name"]: r for r in decode_json(p.read_bytes())["search_list"]}
        for a in amenities:
            label = (
                "공대테니스장"
                if "테니스코트(공대)" == a["name_ko"]
                or (
                    a["source_count"]
                    and re.search(r"테니스코트 [ABC]코트\(공대\)", a["name_ko"] or "")
                )
                else "테니스장"
                if (
                    a["name_ko"] == "잔디 코트"
                    or re.fullmatch(r"잔디코트 \d+", a["name_ko"] or "")
                )
                else None
            )
            if label and label in points:
                r = points[label]
                a.update(
                    latitude=float(r["lat_val"]),
                    longitude=float(r["lon_val"]),
                    coordinate_source_id=p.stem,
                    coordinate_role="court_area_point",
                    coordinate_note="Official named court area; individual court and entrance not located.",
                )
    return relations


def coverage(buildings, amenities, observations, room_rows, manifest):
    checks = []
    rows = []
    initially_empty = {
        b["building_number"]
        for b in BASELINE["buildings"]
        if b["amenity_count"] == 0
        and b["building_number"] not in {"60-1", "500A", "501", "908", "910", "919A"}
    }
    specs = {r["building_number"]: r for r in REVIEW["coverage_checks"]}
    for n, b in buildings.items():
        obs = [
            o
            for o in observations
            if o["campus"] == "gwanak" and o["building_number"] == n
        ]
        facilities = [
            a
            for a in amenities
            if a["building_id"] == b["building_id"]
            and a["category"] != "construction_notice"
        ]
        historical = [
            a
            for a in facilities
            if a.get("record_scope")
            in {
                "historical_room_reference",
                "historical_listing",
                "historical_or_alternate_location_claim",
            }
        ]
        published = [a for a in facilities if a not in historical]
        refs = [r for r in room_rows if r["building_number"] == n]
        source_ids = {b["source_id"]} | {o["source_id"] for o in obs}
        spec = specs.get(n)
        search = "research_map_search_" + n
        if search in manifest:
            source_ids.add(search)
        if n in initially_empty:
            source_ids.update(spec.get("source_ids", []) if spec else [])
            source_ids.update(["graduate_guide_2026", "snu_amenities"])
            for sid in sorted(source_ids):
                s = manifest[sid]
                body = text_page(sid) if s["path"].endswith(".html") else ""
                matched = bool(re.search(r"(?<![\d-])" + re.escape(n) + r"\s*동", body))
                outcome = (
                    "http_failure"
                    if s["status_code"] != 200
                    else "facility_claim_extracted"
                    if any(o["source_id"] == sid for o in obs)
                    else "purpose_or_number_reference"
                    if matched
                    or sid == b["source_id"]
                    or (sid == "research_space_inventory" and refs)
                    else "checked_no_building_specific_public_detail"
                )
                checks.append(
                    dict(
                        check_id="coverage:" + n + ":" + sid,
                        building_id=b["building_id"],
                        source_id=sid,
                        url=s["url"],
                        outcome=outcome,
                        review_method="cached_text_and_explicit_number_search; source map details and guide checked",
                        notes=spec.get("notes")
                        if spec
                        else "No supported extra public amenity record found. Absence from a directory is not proof of absence.",
                    )
                )
        state = (
            "published_facility_records"
            if published
            else "historical_facility_reference_only"
            if historical
            else "purpose_only_public_details_unavailable"
            if spec or refs or n in initially_empty
            else "inventory_only_not_individually_researched"
        )
        if (
            n in initially_empty
            and not facilities
            and spec
            and spec.get("checked_no_published_public_amenities")
        ):
            state = "checked_no_published_public_amenities"
        if b.get("physical_status") == "demolished":
            state = "historical_site"
        rows.append(
            dict(
                building_id=b["building_id"],
                building_number=n,
                name_ko=b["name_ko"],
                inventory_status=b["inventory_status"],
                physical_type=b["physical_type"],
                inventory_confidence=b["inventory_confidence"],
                initially_without_facilities=n in initially_empty,
                research_status=state,
                facility_record_count=len(facilities),
                published_facility_record_count=len(published),
                historical_facility_record_count=len(historical),
                observation_count=len(obs),
                historical_room_reference_count=len(refs),
                public_amenity_absence_verified=False,
                source_ids_json=json.dumps(sorted(source_ids)),
                sources_checked_count=len(source_ids),
                purpose_notes=(spec or {}).get("notes")
                or b.get("purpose_notes")
                or b["name_ko"],
                access_notes=b.get("access_notes")
                or "No general public entry permission established. Check operator access rules.",
                next_verification=(spec or {}).get("next_verification")
                or (
                    "Check current operation, room-level access, and entrances on site."
                    if facilities
                    else "Ask the managing office for a current facility list and access rules; inspect the exterior if permitted."
                ),
            )
        )
    return rows, checks


def finish_review(buildings, amenities, observations, issues, manifest):
    """Keep every input flag and every new flag, with an explicit decision."""
    by_id = {a["amenity_id"]: a for a in amenities}
    old_obs = defaultdict(set)
    for o in BASELINE["observations"]:
        old_obs[o["amenity_id"]].add(o["observation_id"])
    new_obs = {o["observation_id"]: o["amenity_id"] for o in observations}
    crosswalk = []
    for old, ids in old_obs.items():
        targets = sorted({new_obs[o] for o in ids if o in new_obs})
        for target in targets:
            crosswalk.append(
                dict(
                    old_amenity_id=old,
                    amenity_id=target,
                    relation="retained"
                    if old == target and len(targets) == 1
                    else "split"
                    if len(targets) > 1
                    else "merged",
                    reason="Shared stable source observation IDs; floor and reviewed facility identity rules applied.",
                    observation_ids_json=json.dumps(
                        sorted(o for o in ids if new_obs.get(o) == target)
                    ),
                )
            )
    targets = defaultdict(set)
    for c in crosswalk:
        targets[c["old_amenity_id"]].add(c["amenity_id"])
    # Audit every historic flag even when its exact value hash changed.
    current = {i["issue_id"]: i for i in issues}
    baseline_ids = {i["issue_id"] for i in BASELINE["issues"]}
    allissues = {**{i["issue_id"]: dict(i) for i in BASELINE["issues"]}, **current}
    register = []
    for iid, i in allissues.items():
        kind = i["issue_type"]
        eid = i["entity_id"]
        field = i["field"]
        detail = json.loads(i["details_json"])
        entity_targets = targets.get(eid, {eid})
        a = by_id.get(eid) or next(
            (by_id[t] for t in sorted(entity_targets) if t in by_id), None
        )
        status = "unresolved"
        reason = ""
        next_step = ""
        sources = set()
        if a:
            sources.update(json.loads(a["sources_json"]))
        if isinstance(detail, list):
            sources.update(
                d["source_id"]
                for d in detail
                if isinstance(d, dict) and "source_id" in d
            )
        if kind == "possible_duplicate":
            other_id = detail["other_amenity_id"]
            other = by_id.get(other_id)
            if a and other:
                af, bf = a.get("floor"), other.get("floor")
                ar, br = a.get("room"), other.get("room")
                sources.update(json.loads(other["sources_json"]))
                if (
                    a.get("record_scope") == "historical_notice"
                    or a["category"] == "construction_notice"
                ):
                    status = "resolved"
                    reason = "Notice records are source annotations, not a census of outlets. Both source IDs remain."
                elif (
                    a.get("record_scope") == "aggregate_listing"
                    or other.get("record_scope") == "aggregate_listing"
                ):
                    status = "resolved"
                    reason = "Multi-floor aggregate listing is retained separately from floor-specific records; no outlet merge."
                elif af and bf and af != bf:
                    if a["category"] in {
                        "restaurant",
                        "cafe",
                        "vegetarian_restaurant",
                    } and a.get("phone") == other.get("phone"):
                        reason = "Same branch phone but different floors. A relocation or stale floor is possible; distinct outlets are not proven."
                    else:
                        status = "resolved"
                        reason = f"Source records locate separate floors ({af}, {bf}); keep both stable IDs."
                elif ar and br and ar != br:
                    status = "resolved"
                    reason = f"Source room references differ ({ar}, {br}); keep distinct office contacts."
                elif (
                    a["category"] in {"department_office", "administrative_office"}
                    and a.get("phone")
                    and other.get("phone")
                    and a["phone"] != other["phone"]
                ):
                    status = "resolved"
                    reason = "Same office label but different published contact numbers. Keep as office contact records, not proven duplicate places."
                    a["record_scope"] = other["record_scope"] = "office_contact"
                else:
                    reason = "Same label and location remain insufficient to prove one physical entity. Source IDs remain separate."
            else:
                replacements = targets.get(eid, {eid}) & targets.get(
                    other_id, {other_id}
                )
                if replacements:
                    status = "resolved"
                    reason = "Reviewed source matching links both former entities to the same retained ID; see amenity_id_crosswalk."
                else:
                    status = "superseded"
                    reason = "Entity membership changed during floor-aware matching. Use the ID crosswalk and replacement flags."
        elif kind == "ambiguous_entity_match":
            if a and a.get("record_scope") == "aggregate_listing":
                status = "resolved"
                reason = "Multi-floor listing is an aggregate, separate from the two floor-specific outlets."
            elif iid not in current:
                status = "resolved"
                reason = "Explicit floor evidence now gives one compatible match; original ambiguity and ID migration are retained."
            else:
                reason = "No floor or independent branch identity distinguishes the candidates. Keep separate until the operator confirms."
        elif kind == "missing_coordinates":
            if a and a["latitude"] is not None:
                status = "resolved"
                reason = (
                    "Located from "
                    + a["coordinate_role"]
                    + "; coordinate source retained. This is not a surveyed entrance."
                )
                sources.add(a["coordinate_source_id"])
            else:
                reason = "No authoritative point tied to this specific facility/reference. Nearby parking, a road junction, or a parent number cannot locate it."
        elif kind == "building_missing_from_inventory":
            b = buildings.get(eid.split(":", 1)[-1])
            sources.update(
                json.loads(b.get("inventory_evidence_json") or "[]") if b else []
            )
            if b and b.get("identity_status") in {
                "independently_confirmed",
                "confirmed_part_of_complex",
            }:
                status = "resolved"
                reason = (
                    b["inventory_reason"]
                    + " The map-list omission remains recorded; no ID was deleted."
                )
            else:
                reason = (
                    b.get(
                        "inventory_reason",
                        "Reference identity is not independently settled.",
                    )
                    if b
                    else "Reference is not settled."
                )
        elif kind == "suspect_source_name" and eid == "snu_amenity:874":
            status = "resolved"
            reason = "Source body explicitly describes a 2024-12-21 to 2024-12-23 outage. Reclassified as historical construction notice; original name retained."
            sources.add("map_amenity_874")
        elif kind == "missing_detail_record":
            reason = "Official list record exists, but detail endpoint returned an empty object. Independent college evidence supplements the library; the API defect remains."
            sources.add("research_ag_library")
        elif kind == "conflicting_source_values":
            dated = [
                o
                for o in observations
                if a
                and o["amenity_id"] == a["amenity_id"]
                and o.get("effective_date")
                and o["source_id"].startswith("cooperative_notice_")
                and o.get(field)
            ]
            closed = a and a.get("operating_status") == "closure_announced"
            if field.endswith("hours_raw") and (dated or closed):
                status = "resolved"
                reason = "Dated reviewed operator announcement supersedes older undated schedules. Historical claims remain; current operation is not live verified."
            elif (
                field == "building_number"
                and a
                and {str(d.get("value")) for d in detail if isinstance(d, dict)}
                <= {"500", "501", "502", "503", "504"}
                and "500A"
                not in {str(d.get("value")) for d in detail if isinstance(d, dict)}
            ):
                status = "resolved"
                reason = "Official 2026 college notice identifies 501–504 as parts of complex 500. Parent and wing references have different scope; stable building IDs remain separate."
                sources.add("research_science_access")
            elif (
                field == "building_number"
                and a
                and {str(d.get("value")) for d in detail if isinstance(d, dict)}
                <= {"919", "919A", "919B", "919C", "919D"}
            ):
                status = "resolved"
                reason = "Residence operator explicitly distinguishes wings 919A–D within parent 919. Parent/wing scope explains this number difference; it does not settle floor claims."
                sources.add("research_dorm_summary")
            elif iid not in current:
                # Do not claim an operating fact when only the extraction or membership changed.
                status = "superseded"
                reason = "Floor/identity selection or schedule normalization changed the comparison. Original values remain in observations and claims; inspect replacement flags."
            elif (
                field == "floor"
                and a
                and any(
                    re.search(r"[,~-]", str(d.get("value", "")))
                    for d in detail
                    if isinstance(d, dict)
                )
            ):
                status = "resolved"
                reason = "Aggregate floor extent and a single-floor source marker have different scope; both claims remain. Separate outlets are not inferred."
            elif field.endswith("hours_raw"):
                values = [
                    str(d.get("value", "")) for d in detail if isinstance(d, dict)
                ]
                if any(
                    re.search(
                        "유인|무인|24시간|방학|브레이크|라스트|한식당|이탈리안", v
                    )
                    for v in values
                ):
                    reason = "Schedules include staffed/unmanned, season, meal, or service scopes. They are annotated in opening_hours; differences in start/end times remain unverified."
                else:
                    reason = "Published schedules disagree and lack a dated specific update. Source ranking selects a display value, not a verified resolution."
            else:
                reason = "Published floor/phone claims disagree. No dated specific source proves which remains valid."
        if not reason:
            reason = "Review did not establish a supported correction."
        if status == "unresolved":
            next_step = "Check the named operator/manager for the exact floor, room, schedule scope or coordinate; a site visit may be needed."
            if kind == "missing_detail_record":
                next_step = "Ask SNU map staff to repair amenity 5; check library location and hours with the library."
            if kind == "building_missing_from_inventory":
                next_step = "Ask Facilities Management for the number/wing crosswalk and current structure register."
        replacements = [
            j["issue_id"]
            for j in issues
            if j["issue_id"] != iid
            and j["entity_id"] in entity_targets
            and j["field"] == field
            and j["issue_type"] == kind
        ]
        i.update(
            resolution_status=status,
            review_reason=reason,
            next_verification=next_step,
            baseline_flag=iid in baseline_ids,
            reproduced_in_current_build=iid in current,
        )
        register.append(
            dict(
                resolution_id="resolution:" + iid,
                issue_id=iid,
                issue_type=kind,
                entity_id=eid,
                field=field,
                status=status,
                reason=reason,
                evidence_source_ids_json=json.dumps(sorted(s for s in sources if s)),
                evidence_urls_json=json.dumps(
                    sorted({manifest[s]["url"] for s in sources if s in manifest})
                ),
                replacement_issue_ids_json=json.dumps(replacements),
                review_date="2026-11-17",
                next_verification=next_step,
            )
        )
    issues[:] = list(allissues.values())
    for a in amenities:
        linked = [
            i
            for i in issues
            if i["entity_id"] == a["amenity_id"]
            and i["resolution_status"] == "unresolved"
            and i["reproduced_in_current_build"]
        ]
        a["needs_review"] = bool(linked)
        a["has_conflicts"] = any(
            i["issue_type"] == "conflicting_source_values" for i in linked
        )
    return crosswalk, register


def facility_relations(amenities):
    """Link source listing scopes without asserting that floors are one outlet."""
    rows = []
    for a in amenities:
        if a["record_scope"] != "aggregate_listing":
            continue
        for b in amenities:
            if (
                a["amenity_id"] == b["amenity_id"]
                or b["record_scope"] == "aggregate_listing"
            ):
                continue
            same_floor_listing = (
                a["building_id"]
                and a["building_id"] == b["building_id"]
                and a["name_ko"] == b["name_ko"]
                and b.get("floor")
                and b["floor"] in (a.get("floor") or "").replace("-", ",").split(",")
            )
            court_group = (
                (
                    a["name_ko"] == "잔디 코트"
                    and re.fullmatch(r"잔디코트 \d+", b["name_ko"])
                )
                or (
                    a["name_ko"] == "테니스코트(공대)"
                    and re.search(r"테니스코트 [ABC]코트", b["name_ko"])
                )
                or (
                    a["name_ko"] == "종합체육관"
                    and re.fullmatch(r"종합체육관 [ABC]코트", b["name_ko"])
                )
            )
            if same_floor_listing or court_group:
                rows.append(
                    dict(
                        parent_amenity_id=a["amenity_id"],
                        amenity_id=b["amenity_id"],
                        relation="aggregate_listing_contains_source_record",
                        identity_merged=False,
                        reason="Explicit multi-floor extent or operator court-group page; does not establish one physical outlet.",
                        evidence_source_ids_json=json.dumps(
                            sorted(
                                set(json.loads(a["sources_json"]))
                                | set(json.loads(b["sources_json"]))
                            )
                        ),
                    )
                )
    return rows


def search_index_records():
    rows = []
    for path in sorted(RAW.glob("research_map_search_*.json")):
        for i, r in enumerate(decode_json(path.read_bytes()).get("search_list", [])):
            rows.append(
                dict(
                    source_id=path.stem,
                    source_locator=f"search_list:{i}",
                    source_kind=r.get("con_type"),
                    source_record_id=str(r.get("seq")),
                    name_ko=r.get("name"),
                    building_number=r.get("vil_dong_nm"),
                    category_code=r.get("knd_cd"),
                    raw_json=json.dumps(r, ensure_ascii=False),
                    interpretation="Search index reference; may be stale. Not an additional confirmed active facility or building.",
                )
            )
    return rows


def source_reviews(manifest):
    rows = []
    for sid, s in manifest.items():
        if not sid.startswith("research_") and sid not in {
            "map_amenity_5",
            "map_amenity_874",
        }:
            continue
        status = "primary_response_cached"
        notes = "Claims require source-specific interpretation; HTTP success is not factual verification."
        if s["status_code"] != 200:
            status = "http_failure"
            notes = "No usable source response; failure retained with status and hash."
        elif sid in {
            "research_space_inventory",
            "research_admission_map",
            "research_student_map",
            "research_engineering_history",
        }:
            status = "historical_or_revision_uncertain"
            notes = "Source age/context retained. Upload path or retrieval date does not establish current room use, physical presence or operating status."
        elif s["bytes"] < 1500 and s["path"].endswith(".html"):
            status = "short_or_redirect_response"
            notes = "No useful building/facility details extracted from this short response."
        elif sid == "map_amenity_5":
            status = "empty_detail_response"
            notes = (
                "Linked map library exists; detail endpoint returns an empty object."
            )
        elif sid == "map_amenity_874":
            status = "misclassified_notice"
            notes = "Historical December 2024 outage notice, not a library facility; raw source category and name retained."
        elif sid.startswith("research_map_search_"):
            status = "search_index_only"
            notes = "Index may retain stale parking and notice records. No completeness or current-operation guarantee."
        rows.append(dict(source_id=sid, review_status=status, notes=notes))
    return rows
