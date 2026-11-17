# SNU Gwanak dataset review

Reviewed 2026-11-17. Public source research and cached-data review only. No personal visits, surveyed entrances, live opening checks or building footprints were added.

## Result and scope

The exports contain **272 numbered entries**: 237 original map entries and 35 independent or source-only references. They contain **991 Gwanak source facility entities**, **1177 observations across both campuses**, and **1426 hashed source responses**. Facility entities include aggregates, office contacts, historical room records, parking and notices; this is not a count of distinct active businesses.

There are **244 building/reference points**, **982 facility points**, and **9 unplaced facility entities**. Coordinate roles distinguish amenity, building fallback, parking fallback and court-area points. No point is claimed as a surveyed entrance. A parent-complex point does not locate every wing.

The provisional visit view contains **224 original map candidates**. Six connectors, two outdoor practice areas, the outdoor performance area, the demolished pool site, and the three complex parent entries (500, 919, 946) are excluded. Independent reference entries remain outside the goal. Storage and utility buildings remain provisional candidates; this does not grant access. **A complete physical building census has not been established.**

## Inventory evidence

The original map building endpoint and all original IDs remain. Number-specific searches were made for every original gap and additional numbers. The broad official map search for `동` returned 487 index records and no new building IDs beyond the original list. The classroom coordinate response had 88 rows and no extra numbers. These are service responses, not proof of completeness. The index also contains old parking references; those stay in `search_index_records` instead of being treated as new active outlets.

Independent checks found these relationships:

| Reference | Evidence and decision |
| --- | --- |
| 60-1 | The [2026 safety plan](https://psir.snu.ac.kr/event/download?filename=%2Fevent_attachment%2F20260512%2F2026051215112582541.pdf), PDF p100, and an [official outage notice](https://health.snu.ac.kr/일반공지/?mod=document&uid=5751) identify the lawn underground parking structure. Its point is a named parking point, not the café entrance. |
| 71-1 | [Sports operator directions](https://athletics.snu.ac.kr/about/directions) distinguish this teaching/research sports building from gym 71. |
| 104-4 | The [semiconductor institute](https://isrc.snu.ac.kr/) independently gives 104, 104-1 and 104-4 in its address. An official AED record supplies an approximate point. |
| 303 | The [Haedong centre](https://haec.snu.ac.kr/about) gives building 303 and a completion ceremony on 2024-04-25. |
| 500A | The cooperative table uses this suffix. Same-shop contact evidence supports a facility crosswalk; it does not prove that 500A aliases 501. **Unresolved building identity.** |
| 501 | The [college facility table](https://science.snu.ac.kr/campus-life/facility) names this wing; the [2026 access notice](https://physics.snu.ac.kr/boards/notice?bbsidx=15671&md=v) explicitly includes 501–504 in complex 500. Parent and wing IDs remain separate. |
| 901 | The [current residence summary](https://www.snu.ac.kr/campuslife/facilities/dorm) and [food operator](https://snudorm.snu.ac.kr/생활안내/편의시설/음식/) independently name 901. |
| 908 | Older printed material and the general directory use 908. The residence operator locates the same shop contact at 916. Facility identity can be linked; building alias, renumbering or demolition is **unproven**. |
| 910 | A [2007 SNU notice](https://www.snu.ac.kr/snunow/snu_story?bbsidx=75269&md=v) planned demolition; a 2026 guide still cites ATMs. No checked source proves demolition completion, present identity, or the ATM successor location. **Unresolved.** |
| 919A | The [residence summary](https://www.snu.ac.kr/campuslife/facilities/dorm) enumerates 919A–D. Retained as a wing within parent 919. The restaurant operator's B1 floor claim still differs from the guide/map floor 1. |

The additional-number search also retained 502–504, 919B–D, 946A–B and 944; network service notices cite 16A, 16M, 58-1, 200A/B and 122A/C/D/E/F/G/H/I. Older map references 907 and 909 remain historical references. The college library page adds an unresolved 202 versus 75-1 reference. These 25 additional entries are not 25 newly proven current physical buildings. [2024 network notice](https://bcs.snu.ac.kr/bbs/board.php?bo_table=sub6_2&wr_id=822), [BK residence wing table](https://snudorm.snu.ac.kr/생활관-정보/bk생활관/bk생활관-소개/시설안내/), [college library page](https://cals.snu.ac.kr/research/affiliated-facilities).

The 2026 safety plan supplies contextual inspection groups, not a full numbered census. Printed map upload dates are not revision dates. `building_relations` records part-of and possible-alias relationships without merging IDs. `inventory_confidence` concerns the stated identity decision; physical presence and access remain separately unknown.

The [official college article on hidden spaces](https://science.snu.ac.kr/newsroom/view/2/11/1103) says pool 106 was demolished in 2021 and describes remaining wall/tank traces and a park. A [2021 demolition notice](https://imbg.snu.ac.kr/category/board-203-GN-ZJ8xlqQC-20230922104837/?board_mode=VIEW&bid=4317) supports the dated work. It is exported as a demolished site, not an operating pool. The article also describes abandoned bungalows; it does not establish the condition of each numbered bungalow today.

## All 60 original gaps

Every original gap has a coverage record and number-specific official map search, with **384 recorded source checks** in total. Checked sources include map details, the guide, the SNU directory and relevant college/operator sources. Each check records whether it yielded an extracted facility claim, a purpose/reference, an HTTP failure, or no building-specific public detail. Those last outcomes do not prove that a building has no amenities.

| State for original 60 gaps | Entries |
| --- | --- |
| checked_no_published_public_amenities | 6 |
| historical_facility_reference_only | 6 |
| historical_site | 1 |
| published_facility_records | 8 |
| purpose_only_public_details_unavailable | 39 |

**Eight buildings have newer public facility listings. Six other buildings have only one added historical room record each.** The six records are from the labelled space-inventory section of an attachment to a 2021 engineering notice. They do not establish current facilities. The 174 historical room rows are also retained in a separate table. Remaining warehouse/residence/utility entries have purpose evidence and stated information limits. The six connector reviews found no separately published amenity in the checked sources; absence remains unverified.

| Original gap | Newer published listings | Historical room listings |
| --- | --- | --- |
| 105-1 | 3 | 0 |
| 105-2 | 6 | 0 |
| 139-1 | 1 | 0 |
| 30 | 0 | 1 |
| 40 | 1 | 0 |
| 41 | 0 | 1 |
| 42 | 0 | 1 |
| 42-1 | 1 | 0 |
| 44 | 0 | 1 |
| 56-1 | 1 | 0 |
| 68 | 0 | 1 |
| 917 | 12 | 0 |
| 950 | 1 | 0 |
| 99-1 | 0 | 1 |

Newer evidence includes the [quantum centre contact](https://nextquantum.snu.ac.kr/), [2025-12-31 institute room inventory](https://snulamp.snu.ac.kr/유전공학연구소_2026/), [incubator programme](https://startup.snu.ac.kr/sub1_3_g.php), [instrument reservation page](https://irf.snu.ac.kr/possessed_device/possessed_device.php?sk=XRD), [wind laboratory contact](https://mana.snu.ac.kr/introduction/contact), [sloshing facility page](https://naoe.snu.ac.kr/research/facility?facidx=3), [917 residence facilities](https://snudorm.snu.ac.kr/생활관-정보/학생생활관/대학원생활관/917동/), and [IVI headquarters contact](https://www.ivi.int/contact-us/). A listing is not a current open-door check. Residence rooms are controlled spaces; laboratories need manager approval.

## Review ledger and extraction fixes

All **192 original flags remain**: **64 resolved**, **32 superseded by corrected comparisons**, and **96 unresolved**. Superseded does not mean the operating fact was proved. The expanded ledger has **305 rows**, including newly exposed issues and resolved placement flags. The current build has **134 unresolved flags**. Flags can overlap one place and must not be read as a venue count.

| Original flag category | Decision | Flags |
| --- | --- | --- |
| ambiguous_entity_match | resolved | 3 |
| ambiguous_entity_match | unresolved | 1 |
| building_missing_from_inventory | resolved | 7 |
| building_missing_from_inventory | unresolved | 3 |
| conflicting_source_values | resolved | 8 |
| conflicting_source_values | superseded | 32 |
| conflicting_source_values | unresolved | 74 |
| missing_coordinates | resolved | 8 |
| missing_coordinates | unresolved | 6 |
| missing_detail_record | unresolved | 1 |
| possible_duplicate | resolved | 37 |
| possible_duplicate | unresolved | 11 |
| suspect_source_name | resolved | 1 |

Changes include:

- Parse bare `지하` as B1; parse repeated floor labels and retain aggregate floor extents. Prevent an unknown floor from joining two known different floors. Prevent different rooms from joining through a shared name or phone.
- Keep multi-floor and court-group summaries separate from individual outlets/courts. Add `facility_relations`. Preserve map IDs and provide `amenity_id_crosswalk` for every earlier facility ID, including splits.
- Correct the partial removal of a 070 phone number from the Prepper name. Keep distinct office contacts and floor-specific study/parking records.
- Normalize interval punctuation and repeated day labels; prefer a specific map day over its daily fallback while retaining all structured source slots. Keep staffed/unmanned, seasonal, meal and break conditions in schedule records.
- Reclassify map amenity 874 as a historical December 2024 outage notice. Preserve its raw name, category and body; no replacement library was invented.
- Retain library 5 from its linked map record and add college evidence, while keeping the empty detail response and the 202/75-1 location issue open.
- Preserve the dated library café closure, GS25 reopening/24-hour claim, 2026 bookstore hours, and Mega Coffee opening at 32-1. Two further images confirm the 2025 Dongwon café and restaurant reopenings. The café image gives weekday 08:15–17:45 and Saturday/public-holiday closure; Sunday is not separately specified.
- Visually checked temporary Gong Cha and Student Center closure images are recorded as expired exceptions. They do not replace November schedules. The dated temporary travel-agency move to 940 floor 3 has no verified return date and remains in the notice review notes.

Five images supply selected operating facts in `curation.json`; two further images have selected temporary facts in `notice_reviews`. This is not full OCR verification. Other image OCR remains explicitly unverified.

| Open current category | Flags |
| --- | --- |
| ambiguous_entity_match | 2 |
| building_missing_from_inventory | 19 |
| conflicting_source_values | 90 |
| missing_coordinates | 9 |
| missing_detail_record | 1 |
| possible_duplicate | 13 |

## What still needs verification

The full issue reasons, source URLs, checked sources and next actions are in `resolution_register` and `building_coverage_checks`.

| Open building reference | Why it remains open |
| --- | --- |
| 122A | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122C | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122D | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122E | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122F | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122G | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122H | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 122I | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 16A | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 16M | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 200A | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 200B | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 202 | Undated college library text calls the third dining/library site 202, while the map links library 5 to 75-1. A former-number or source-error crosswalk remains unverified. |
| 500A | Operator uses 500A while the college places a shop in 501. Shared phone supports a facility crosswalk, but does not prove a building-number alias. |
| 58-1 | Explicit number in a 2024 campus network service notice. A wing/renumbering crosswalk and present physical identity are not public in the sources checked. |
| 907 | Printed campus map groups 907–909 as international residences; current residence summary instead uses 915–917. Identity and present physical status require Facilities Management. |
| 908 | Printed map and general directory cite 908, but current residence sources use 915–917 and locate the same shop phone at 916. A number-to-number alias or demolition is unproven. |
| 909 | Printed campus map groups 907–909 as international residences; current residence summary instead uses 915–917. Identity and present physical status require Facilities Management. |
| 910 | A 2007 SNU notice planned demolition of 910, while the 2026 guide still cites ATMs there. This establishes a historical reference, not demolition completion or present identity. Facilities Management must confirm the structure and successor locations. |

Unplaced facilities:

| Facility ID | Source name | Building |
| --- | --- | --- |
| venue:005778575dc1cea7 | 보조운동장 | unknown |
| venue:0cd873a820eb9c94 | 농협은행 ATM | 910 |
| venue:6ffb7b8cd799eaa1 | 보조배터리공유서비스 | 503 |
| venue:709ad10a9b9f20e7 | 농구장(공대) | unknown |
| venue:8b4263a0f725b81d | 경비실 | 502 |
| venue:afe5daec19c4979b | 농구장(기숙사삼거리)(예약불가) | unknown |
| venue:bfae1514758edeae | 주차요금 정산기 | 502 |
| venue:d0465bb25c60b2bc | 풋살장(기숙사삼거리) | unknown |
| venue:e6cbb53ddf8593cb | 신한은행 ATM | 910 |

Of the original 14 unplaced facilities, eight are now located or linked to a source-located entity; six remain unplaced. Three newly extracted services in wings 502/503 add unplaced records, giving 9 total. Do not reuse the common 500-complex point as proof of a 502/503 service location. The official named tennis-area points locate groups/courts approximately; a nearby parking point was not substituted for the auxiliary sports field.

Facilities Management must provide a current building/wing register and number crosswalk to settle physical completeness, old residence references, and unknown suffixes. Operators must confirm unresolved floors, room identities, schedule scopes, branch phones, and the old 910 ATMs. Hoam responses did not provide useful room-level details; some department paths returned 404, while the quantum home page supplied a usable contact. A permitted site visit can record entrances, visible operating notices and public access, and can distinguish adjoining physical wings. No visits were inferred. Footprints remain unavailable; the cached optional Overpass request returned 406.

## Validation and rebuild

The cached-data validator passed **5510 checks** over **27 tables** and **1426 source hashes**. It verifies IDs and relationships, every CSV/Parquet/DuckDB value, source bytes/hashes, campus/coordinate bounds and provenance, GeoJSON agreement, review links, crosswalk coverage and empty visits. These are integration/data-integrity checks, not change-detection tests. Physical completeness and present opening hours are not asserted.

Run from the original workspace:

```sh
uv run python scripts/build_dataset.py
uv run python scripts/validate_dataset.py
uv run python scripts/write_review_report.py
uv run python scripts/package_dataset.py
```

`collect_research.py` uses `research_sources.json` and the saved gap list to reproduce research acquisition. The full raw cache stays in the workspace. The ZIP includes exports, database, decisions, docs and scripts. `package_validation.json` checks ZIP CRCs, exact membership, every member SHA-256, and the actual extracted database. The archive checksum is in `snu-campus-data.zip.sha256`.
