# Gwanak campus dataset

The finished dataset for the map. It is maintained by hand; there is no build step. The web app imports `places.json` directly.

| File | Contents |
| --- | --- |
| `places.json` | Buildings and spots, including shops and services. One record per line. |
| `utilities.json` | Campus utility overlays. One record per line. |
| `mapbox_pois.json` | Snapshot of the Mapbox points of interest on campus (from `scripts/mapbox_pois.py`). |
| `mapbox_unlinked.json` | Mapbox points of a kind we cover that are not linked to a place, each with the reason. |

## Check every edit

```sh
uv run python scripts/dataset.py format   # canonical order and layout
uv run python scripts/dataset.py check    # must print OK
```

`check` fails on:

- Unknown fields, categories, building types or statuses.
- IDs used twice, including merged IDs (`aka`).
- Building numbers used twice, and spots in a building that is not in the list (a building lists its wings in `parts`).
- Points outside the campus, or a spot more than 400 m from its building.
- Hours that are not `Closed`, `24 hours` or `HH:MM–HH:MM, …`. Floors that are not `1`, `B1`, `1, 2`, ….
- Missing or unused photo files in `web/public/photos`.
- Possible duplicates: two spots in one building with the same or a contained name (Korean or English), or the same phone in the same category. Separate places with similar names are listed in `DISTINCT` in the script.
- Mapbox links (`mb`) that are used twice, unknown, or more than 150 m away. Each Mapbox café, restaurant, shop, library, gym, stadium, museum, college or campus building marker point must be linked or listed in `mapbox_unlinked.json`. An unlinked point with `"hide": true` is wrong (for example, the place moved or was mislabeled), and the map hides it.

## Fields

Buildings: `id` (`gwanak:<n>`), `n` (building number, a string), `parts` (wing numbers), `ko`, `en`, `t` (building, complex, residential_building, storage_building, utility_building), `lat`, `lon`, `phone`, `photo`, `mb` (Mapbox feature ID, or list of IDs when a building has multiple Mapbox labels).

Spots: `id`, `n`, `ko`, `en`, `c` (category), `f` (floors), `lat`, `lon`, `phone`, `web`, `wd`/`sa`/`su` (hours on weekdays, Saturday, Sunday and holidays), `vac` (vacation hours), `note`/`noteKo` (hours note in English and Korean), `seats`, `st` (opening status), `photo`, `pa`/`pu` (photo author and link), `mb` (Mapbox feature ID or list of IDs).

`aka` lists the IDs of records merged into this one. Old links resolve to the kept record; `web/migrations/0004_merge_places.sql` moved stored marks and photos.

Shops use `bookstore`, `stationery`, `gift_shop`, `optician`, `florist`, `art_supply` and `retail`. Services use `bank`, `post_office`, `pharmacy`, `health`, `hospital`, `copy_shop`, `service` and `support_center`.

## Utilities

`utilities.json` is an array. Each record has these fields.

| Field | Type and use |
| --- | --- |
| `id` | Unique string from the source dataset. |
| `kind` | `atm`, `aed`, `parking`, `bicycle`, `mobility`, `restroom` or `smoking`. |
| `ko`, `en` | Korean and English labels. |
| `lat`, `lon` | Numeric coordinates in decimal degrees. Indoor utilities can share a building point. |
| `n`, `f` | Building number and floor strings, when known. Both are required for accessible restrooms. Floor lists can include basements, for example `B1, 1, 2`. |
| `wd`, `sa`, `su` | Optional ATM hours, in the same format as spot hours. |

The overlay uses records from `41cb8f6~1:data/processed/amenities.csv` and `accessibility_buildings.csv` at the same revision. An accessible restroom record lists all documented floors in one building. Construction notices are excluded.

## Naver Maps

Open the Naver Maps place link and confirm the name and location match the campus record. Copy the ID from `/p/entry/place/<id>` into `naver` as a string. The app shows the exact listing link when this field is set.

Other entries open a Naver Maps search. Use `naverSearch` to override the default term when another query returns a better match. Check the result name and coordinates against the campus record.

The [Naver Local Search API](https://developers.naver.com/docs/serviceapi/search/local/local.md) returns names, coordinates, and a `link` field that can point to the business website. It has no place ID field.

## Mapbox

`mb` links a building or spot to the Mapbox Standard POI(s) at the same place (a single ID, or an array when a building spans multiple Mapbox labels). A linked place can use coordinates from a more precise source. The map hides Mapbox's icon while our marker shows, and a click on Mapbox's icon opens our place. To refresh the snapshot:

```sh
uv run python scripts/mapbox_pois.py
uv run python scripts/dataset.py check
```

New Mapbox points then fail the check until they are linked or listed in `mapbox_unlinked.json`.
