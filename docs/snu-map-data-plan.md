# SNU campus map: data needed before implementation

Checked: 2026-11-17. Assumed scope: Gwanak campus. This is a source assessment and collection plan, not a complete building or venue dataset.

Collection and review results are now in [snu-dataset-review.md](snu-dataset-review.md). This document preserves the initial source assessment. The normalized exports and per-building coverage are available; a complete physical census remains unproved.

## Decision

The three amenities sources are enough to begin collecting venues. They cannot establish a complete building checklist. Add the official SNU campus map as a fourth source, plus dated operator notices and facility websites for updates. See the [amenities audit](snu-amenities-source-audit.md) for exact URLs, page references, and conflicts.

## Spatial evidence

- SNU's [campus map guide](https://cals.snu.ac.kr/about/campus/map) describes searching buildings by name and number, amenity categories, and accessibility facilities. Its stated counts describe the service; they are not a verified current total of all physical buildings.
- The [official map](https://map.snu.ac.kr/web/main.action) is a separate source from the text amenities directory.
- The map's [amenities endpoint](https://map.snu.ac.kr/api/amenities.action) returned nine library-category rows during this check. Fields include source amenity ID (`convin_inst_seq`), Korean/English names, building reference (`vil_dong_nm`), floor, and latitude/longitude. Its default response is not an export of every amenity or every building.
- Example: the main library record has building `62`, floor `FL01`, latitude `37.4594`, longitude `126.95199`. This establishes a supplied map point; it does not establish an entrance or survey accuracy.
- The [restaurant accessibility endpoint](https://map.snu.ac.kr/api/disabled/restaurant.action) also exposes amenity points and building references. It is a category-specific response, not proof of full coverage.
- The default library response includes a record at building `104` whose Korean name is a power-outage notice. Treat map fields as source claims requiring review, not clean canonical names.
- Direct shell requests to the map root and desktop page returned HTTP 403. Web retrieval could read the desktop page and JSON endpoint. A repeatable bulk acquisition method, building endpoint, pagination, coverage, coordinate reference system, and reuse conditions remain unverified. Do not make the app depend on an undocumented live endpoint.
- Some official [printed maps](https://eng.snu.ac.kr/sites/default/files/welcome_compass.pdf) explicitly omit buildings. They can help cross-check a list but cannot prove the checklist is complete.

## Collection model

Keep buildings, venues, sources, and personal visits separate. A cafe closure must not remove a building or erase its visits.

### Buildings

- Stable internal ID; campus; official building number as text, including suffixes such as `104-1` or `500A`.
- Korean/English names; former names and other aliases.
- Map point and its source; location type such as building point or verified entrance.
- Building footprint if available; record how a numbered building relates to physical wings and connected structures.
- Building state, access restrictions, and inclusion in the visit goal.
- Source URL and source record ID; source publication/effective date if supplied; retrieval date; verification date and method; unresolved claims.

### Venues and services

- Stable internal ID; category; Korean/English names and aliases; building link; floor; room or entrance notes.
- Operator; phone; source links; optional seating, menu, prices, and facilities.
- Opening hours with weekday, weekend, holiday, term/vacation, meal-break and staffed/unmanned distinctions.
- Operating state, effective dates, and verification evidence. Unknown hours must remain unknown.

### Visits

- Building ID; visit time; optional notes and photos.
- A consistent visit rule. Suggested starting rule: reaching a public entrance counts; record interior visits separately.
- Separate exclusions and access restrictions from visited/unvisited status. Define whether residences, utility structures and buildings under construction belong in the goal.

## Mapbox preparation

Start with verified points. Add footprints when their source and building matches are sound. Mapbox supports custom GeoJSON polygons as documented in its [official example](https://docs.mapbox.com/mapbox-gl-js/example/geojson-polygon/). Use stable application building IDs for visits; display geometry can change without changing those IDs. GeoJSON positions use longitude before latitude; transform and validate source coordinates before export.

Mapbox is the renderer for this plan. The source assessment has not shown that its base map supplies a complete SNU building-number inventory.

## Collection order and completion criteria

1. Establish the Gwanak boundary and building inclusion rule. Locate and acquire a building inventory, with coverage explicitly recorded.
2. Preserve raw source files/responses and extract the guide, official directory, cooperative venue tables and dated notices.
3. Merge by campus, building, floor, operator and aliases. Keep field-level source evidence and conflicting claims.
4. Match amenities to buildings; review unmatched records, duplicate candidates, suffixes and missing coordinates.
5. Verify uncertain hours, openings, closures and access details using operator pages or visits. Prioritize dated specific evidence over undated tables, while keeping uncertainty visible.
6. Export building/venue data and map geometry. Record counts and gaps after extraction; do not claim completeness before reconciliation.

Ready for a first map: every included building has an ID, name, number, source and validated map location; uncertain matches remain flagged. Ready to claim a complete visit checklist: the inventory has also been checked for omitted structures and the scope rule is fixed. Full venue extraction and full building acquisition remain to be done.
