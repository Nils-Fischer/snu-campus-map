/* The map data the first view needs: the tiles under the campus overview and the Latin label
   fonts. The page fetches them before the map code runs (campus.ts), and the Worker names them in
   a Link header, so the browser starts them with the HTML (worker/index.ts). */
import { CAMPUS_BOUNDS } from "@snu-campus-map/campus/data";
import { coreTilePaths } from "@snu-campus-map/campus/tiles";

export const MAP_DATA_PREFETCH = [
  ...coreTilePaths(CAMPUS_BOUNDS),
  "/fonts/Noto Sans Regular/0-255.pbf",
  "/fonts/Noto Sans Bold/0-255.pbf",
];
