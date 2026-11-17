# SNU Gwanak amenities source audit

Checked: 2026-11-17. Research only. Scope: amenity names, categories, building references, hours, and source quality. Building geometry and the full building inventory are outside this audit.

The later [dataset review](snu-dataset-review.md) records dated corrections, building evidence, source checks and the resolution ledger. The comparisons below preserve the initial audit; some are now explained or superseded.

## Findings

Use the graduate guide as a starting inventory, the SNU directory for cross-checks, and cooperative tables plus dated notices for operational evidence. None proves that every listed venue is open now or that the list is complete. Preserve conflicting claims and their sources.

The correct cooperative domain is **snuco.snu.ac.kr**. SNU's [official amenities page][amenities] links to it; its [home page][coop] identifies the SNU cooperative and links to the [café directory][cafes]. This confirms `snuco`, rather than the suggested `snucoop` spelling.

## Exact sources and access results

| Source | URL and result |
| --- | --- |
| 2026 guide, Environment graduate school | [Publication page, dated 2026-01-28][gses-post]. Its [PDF attachment][gses-pdf] returned HTTP 404 through both web fetch and curl. |
| 2026 guide, Business school | [Publication page, dated 2026-01-28][cba-post]. Its [PDF attachment][cba-pdf] also returned HTTP 404 through web fetch and curl. |
| Official guide copy actually inspected | [Industrial Engineering publication page, dated 2026-02-06][ie-post]; downloaded its attachment using the page's download action. A second [official Computational Science publication page][cst-post] provides this [direct PDF][guide]. Both downloaded PDFs have the same SHA-256: `eb8c4e3f3da683ef8f4a594189fb42bb1bcbab8a07343febf12b588ff32f4245`. This does not prove identity with the inaccessible attachments above. |
| SNU Amenities Directory | [www.snu.ac.kr/campuslife/facilities/amenities][amenities]. Full page inspected. No change to the `new.snu.ac.kr` host was needed. |
| Cooperative Café Directory | [snuco.snu.ac.kr/카페안내/][cafes]. Full table inspected. The page heading says restaurant information, but its table contains cafés. |
| Cooperative update sources | [Home][coop], [notice archive][notices], and [Mega Coffee opening notice][mega]. Archive and home expose dated notice titles. The opening notice's text fetch omitted the article body; its HTML metadata supplied its description. |

The guide was converted with AnyDoc. Page text and selected rendered tables were also checked directly. Printed page numbers are **six less than PDF file page numbers** in these sections: printed 53 is PDF page 59; printed 69 is PDF page 75.

## Coverage and gaps

### Graduate guide

The inspected copy covers these requested printed pages:

| Printed pages | Contents useful for amenity records |
| --- | --- |
| 53 | Copy shops and Kyobo bookstore; building/floor, phone, some hours or unmanned-operation notes. |
| 54 | Section divider. |
| 55–57 | Dining tables; building, floor, user group, phone where supplied, weekday/weekend hours, some meal breaks. |
| 57–59 | Café tables; building references and term-time hours, occasional vacation exceptions. |
| 59–60 | Convenience shops and souvenir shops; locations, brands, hours, some staffed/unmanned notes. |
| 64–65 | Sports facilities available for reservation; facility categories, booking windows and use hours. |
| 65–67 | Sports centres, gyms and dorm sports facilities; locations, facilities, hours and some access limits. |
| 68 | Separate bank/branch and ATM columns for NH, Shinhan, Woori, the post office and KB. No opening-hours column. |
| 69 | Health Service Center: services, booking guidance, contacts and consultation table; Gwanak location is building 63, floor 3. |

These are document claims, not verified operating conditions. The opening note calls the guide reference material and directs readers to each institution's notices. Its December 2025 statement concerns rules/regulations, not a verified date for every amenity row. Dining and healthcare text also allows schedule changes. [Guide][guide]

### SNU Amenities Directory

The inspected page covers dining/cafés, convenience shops, bookstore, souvenirs, pharmacy and other shops/services. It usually gives building/floor and often phone; only selected services have hours. Examples of the latter category include barber, laundry, copying, travel, keys/stamps and optician. It links to cooperative menus and the campus map. It has no sports, bank/ATM or clinic inventory in its displayed amenity sections. No visible update date establishes when its individual records were checked. [SNU directory][amenities]

### Cooperative Café Directory and adjacent tables

The café table adds seats or takeaway format, menu type, phone, and weekday/Saturday/holiday hours marked as term-time hours. It retains a music-school café closure note beginning 2023-09-01. That note alone cannot establish the closure's present state. The table has no visible per-row verification date. [Café directory][cafes]

The [convenience-store table][stores] adds staffed hours within 24-hour operation and some vacation schedules. It includes a Yeongeon-campus shop, so campus filtering is required. [Other facilities][other] covers art supplies, travel, flowers, sporting goods, keys/stamps, laundry and mobile service, with hours and contacts. These pages expand coverage but do not establish campus-wide completeness.

## Concrete conflict and update evidence

| Item | Evidence and treatment |
| --- | --- |
| New Mega Coffee, building 32-1, floor 1 | Cooperative archive dates the announcement 2026-11-10; its title announces opening on 11/12. HTML description gives weekdays 07:30–20:00 and weekends/holidays 09:00–18:00. The inspected café table omits it. Treat this as a dated opening claim; the table is not a complete update feed. [Archive][notices], [notice][mega], [table][cafes] |
| Café naming at buildings 109 and 113 | Guide pp. 58 uses 느티나무자하연점 and 느티나무동원관점; cooperative uses 카페109 and 카페113 by 스누코스. SNU's 2026-09-29 article discusses former names and café changes. Retain aliases; do not create duplicate venues from names alone. [Guide][guide], [table][cafes], [SNU news][news] |
| Library café, building 62 | Guide p. 57 and SNU directory list it; cooperative café table omits it. Absence is not evidence of closure. [Guide][guide], [SNU][amenities], [cooperative][cafes] |
| The Venti, building 200 | Guide p. 59 gives weekday opening at 08:00; cooperative café table gives 07:00. Neither row has a visible revision date that resolves this. [Guide][guide], [table][cafes] |
| 220 convenience shop | SNU directory says floor 1; guide p. 59 and cooperative say B1. Guide weekday hours start 09:30; cooperative term-time hours start 08:30. Flag floor and schedule separately. [SNU][amenities], [guide][guide], [store table][stores] |
| 500 convenience shop | SNU directory says building 500, floor 2; guide p. 59 says building 500, floor 1; cooperative says 500A, floor 1. Keep the building suffix and floor claims for review. [SNU][amenities], [guide][guide], [store table][stores] |
| Global dorm convenience shop | SNU directory says 908, floor 1; guide p. 60 says 916, B1; cooperative says 916, floor 1. No source checked here resolves this conflict. [SNU][amenities], [guide][guide], [store table][stores] |
| Café 1847, building 104-1 | Guide p. 58 gives 08:00–18:00 weekdays; cooperative gives 08:30–18:30. [Guide][guide], [table][cafes] |

SNU's September 2026 news article supports that café names and formats changed. It does not validate every café-table row or settle the hour conflicts. [SNU news][news]

## Use in the personal map

Recommendations based on this audit:

- Store each source claim with URL, PDF printed page where relevant, observation date and any stated publication/effective date. Keep observation date separate from operating-status verification.
- Keep Korean names and aliases. Link amenities to building IDs, with floor as a separate field. Preserve suffixes such as `104-1` and `500A`. Multiple amenities can share a building.
- Record term/vacation schedules, break times, staffed hours and access limits separately. A blank cell is unknown, not closed. The guide's yellow shading means vegetarian options or ingredient removal, not a guarantee that all food is vegetarian.
- Use dated notices to propose updates. Do not silently replace unresolved floors or hours. A venue missing from one table needs review.
- Check sports conditions on the [Sports Promotion Center site][sports], which exposes reservations, notices and a mySNU login requirement. Check clinic details on the [Health Service Center site][health], which has schedules and dated closure notices. Its fetched home page also shows an old date in the “today” widget, so that widget needs validation.
- These amenity lists cannot establish the denominator for “visit every building.” Use the separate building inventory for that goal; store personal building visits independently of venue status.

No exhaustive venue count, real-time opening claim, coordinate accuracy claim, or reuse licence is established by this audit.

[gses-post]: https://gses.snu.ac.kr/news/notice/notice?bbsidx=5904&md=v
[gses-pdf]: https://gses.snu.ac.kr/news/notice/notice?bbsidx=5904&fileidx=4979&md=down
[cba-post]: https://cba.snu.ac.kr/campus/data?bbsidx=25517&md=v
[cba-pdf]: https://cba.snu.ac.kr/campus/data?bbsidx=25517&fileidx=27219&md=down
[ie-post]: https://ie.snu.ac.kr/grad_announcement/document/639/?mod=document&uid=2860
[cst-post]: https://cst.snu.ac.kr/news/post.php?id=cst-notice-78
[guide]: https://cst.snu.ac.kr/uploads/attachments/attachment-notice-078-01-5f6418e680.pdf
[amenities]: https://www.snu.ac.kr/campuslife/facilities/amenities
[coop]: https://snuco.snu.ac.kr/
[cafes]: https://snuco.snu.ac.kr/%EC%B9%B4%ED%8E%98%EC%95%88%EB%82%B4/
[stores]: https://snuco.snu.ac.kr/%ED%8E%B8%EC%9D%98%EC%A0%90/
[other]: https://snuco.snu.ac.kr/%EA%B8%B0%ED%83%80%ED%8E%B8%EC%9D%98%EC%8B%9C%EC%84%A4/
[notices]: https://snuco.snu.ac.kr/category/board-200-GN-O988T4I3-20231030133932/
[mega]: https://snuco.snu.ac.kr/12729/
[news]: https://snu.ac.kr/snunow/snu_story?bbsidx=176312&md=v
[sports]: https://athletics.snu.ac.kr/
[health]: https://health4u.snu.ac.kr/index.do
