/* The self-hosted basemap tiles. The Worker copies this area from the Protomaps daily build into
   R2 (worker/tiles.ts), and the map may not pan or zoom out of it (src/map.ts). */

/** Gwanak campus and about 2.5 km around it: [[west, south], [east, north]]. */
export const TILE_BOUNDS: [[number, number], [number, number]] = [
  [126.923, 37.422],
  [126.986, 37.495],
];
/** The widest phone view of TILE_BOUNDS is about zoom 11.7, so lower tiles are never shown. */
export const TILE_MINZOOM = 11;
/** The last zoom of the Protomaps build. MapLibre overzooms past it. */
export const TILE_MAXZOOM = 15;
/** Zoom of the tiles that show the whole campus on first load. */
const CORE_ZOOM = 14;

export const tilePath = (z: number, x: number, y: number) => `/tiles/${z}/${x}/${y}.mvt`;

function tileX(lon: number, z: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function tileY(lat: number, z: number) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
}

/** Every [z, x, y] that covers `bounds` from zoom `min` to `max`. */
export function tilesIn(
  bounds: [[number, number], [number, number]],
  min: number,
  max: number,
): Array<[number, number, number]> {
  const [[west, south], [east, north]] = bounds;
  const tiles: Array<[number, number, number]> = [];
  for (let z = min; z <= max; z++) {
    for (let x = tileX(west, z); x <= tileX(east, z); x++) {
      for (let y = tileY(north, z); y <= tileY(south, z); y++) tiles.push([z, x, y]);
    }
  }
  return tiles;
}

/** The tiles under the campus overview, which the page fetches before the map code runs. */
export function coreTilePaths(campus: [[number, number], [number, number]]): string[] {
  return tilesIn(campus, CORE_ZOOM, CORE_ZOOM).map(([z, x, y]) => tilePath(z, x, y));
}
