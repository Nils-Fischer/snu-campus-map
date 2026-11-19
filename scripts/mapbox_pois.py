"""Save the Mapbox points of interest on the Gwanak campus to data/mapbox_pois.json.

The map draws these from the same tiles (mapbox-streets-v8, layer poi_label). The
snapshot lets validate.py and the web app link our places to Mapbox's by feature ID.

    uv run --with mapbox-vector-tile python scripts/mapbox_pois.py

The token comes from MAPBOX_TOKEN or web/.env (VITE_MAPBOX_TOKEN).
"""

import gzip
import json
import math
import os
import re
import urllib.request
from pathlib import Path

import mapbox_vector_tile

ROOT = Path(__file__).resolve().parent.parent
PLACES = ROOT / "data" / "places.json"
OUT = ROOT / "data" / "mapbox_pois.json"
ZOOM = 16
EXTENT = 4096
# Keep points this close to one of our buildings: the tiles also cover the town around campus.
NEAR_M = 200


def token() -> str:
    if value := os.environ.get("MAPBOX_TOKEN"):
        return value
    env = (ROOT / "web" / ".env").read_text()
    return re.search(r"^VITE_MAPBOX_TOKEN=(\S+)", env, re.M).group(1)


def tile_of(lat: float, lon: float) -> tuple[int, int]:
    n = 2**ZOOM
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    dy = (a[0] - b[0]) * 111_320
    dx = (a[1] - b[1]) * 111_320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def main() -> None:
    buildings = [(b["lat"], b["lon"]) for b in json.loads(PLACES.read_text())["buildings"]]
    lats = [p[0] for p in buildings]
    lons = [p[1] for p in buildings]
    x0, y1 = tile_of(min(lats), min(lons))
    x1, y0 = tile_of(max(lats), max(lons))
    key = token()
    pois = {}
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            url = f"https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/{ZOOM}/{x}/{y}.vector.pbf?access_token={key}"
            request = urllib.request.Request(url, headers={"Referer": "http://localhost:5173/"})
            raw = urllib.request.urlopen(request).read()
            tile = mapbox_vector_tile.decode(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
            for feature in tile.get("poi_label", {}).get("features", []):
                px, py = feature["geometry"]["coordinates"]
                n = 2**ZOOM
                lon = (x + px / EXTENT) / n * 360 - 180
                lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1 - py / EXTENT) / n))))
                if min(metres((lat, lon), b) for b in buildings) > NEAR_M:
                    continue
                p = feature["properties"]
                pois[feature["id"]] = {
                    "id": feature["id"],
                    "name": p.get("name"),
                    "ko": p.get("name_ko"),
                    "en": p.get("name_en"),
                    "class": p.get("class"),
                    "maki": p.get("maki"),
                    "category": p.get("category_en"),
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                }
    records = sorted(pois.values(), key=lambda p: (p["maki"] or "", p["name"] or "", p["id"]))
    OUT.write_text(
        "[\n" + ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in records) + "\n]\n"
    )
    print(f"{len(records)} points of interest -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
