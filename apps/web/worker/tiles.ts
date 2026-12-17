/* Serve the campus basemap tiles from R2, and copy them each week from the Protomaps daily build.
   R2 holds plain MVT. The runtime gzips each response, and the edge cache keeps the result. */
import { PMTiles } from "pmtiles";
import { TILE_BOUNDS, TILE_MAXZOOM, TILE_MINZOOM, tilesIn } from "@snu-campus-map/campus/tiles";
import type { Env } from "./env";

const BUILD_URL = "https://build.protomaps.com";
const DAY_MS = 86_400_000;
const PARALLEL = 8;
const TILE_HEADERS = {
  "content-type": "application/vnd.mapbox-vector-tile",
  "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
  "access-control-allow-origin": "*",
};
const TILE_PATH = /^\/tiles\/(\d+)\/(\d+)\/(\d+)\.mvt$/;
const r2Key = (z: number, x: number, y: number) => `tiles/${z}/${x}/${y}.mvt`;

const inArea = new Set(
  tilesIn(TILE_BOUNDS, TILE_MINZOOM, TILE_MAXZOOM).map(([z, x, y]) => r2Key(z, x, y)),
);

function buildName(time: number) {
  return new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
}

/** The newest daily build. Today's build may not be up yet, so look back two days. */
async function latestBuild(time: number): Promise<PMTiles> {
  for (let back = 0; back < 3; back++) {
    const url = `${BUILD_URL}/${buildName(time - back * DAY_MS)}.pmtiles`;
    const head = await fetch(url, { method: "HEAD" });
    if (head.ok) return new PMTiles(url);
  }
  throw new Error("No Protomaps build in the last three days.");
}

async function copyTile(env: Env, build: PMTiles, z: number, x: number, y: number) {
  const tile = await build.getZxy(z, x, y);
  // An empty tile has no entry in the archive. Store it empty, so it is not fetched again.
  const data = tile?.data ?? new ArrayBuffer(0);
  await env.TILES.put(r2Key(z, x, y), data, {
    httpMetadata: { contentType: TILE_HEADERS["content-type"] },
  });
  return data.byteLength;
}

/** Copy every tile of the campus area from the newest Protomaps build to R2. */
export async function refreshTiles(env: Env, time: number): Promise<void> {
  const build = await latestBuild(time);
  const pending = tilesIn(TILE_BOUNDS, TILE_MINZOOM, TILE_MAXZOOM);
  const total = pending.length;
  let bytes = 0;
  const worker = async () => {
    for (let next = pending.pop(); next; next = pending.pop()) {
      const size = await copyTile(env, build, ...next);
      bytes += size;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  console.log(`Copied ${total} tiles (${bytes} bytes) from ${build.source.getKey()}.`);
}

function tileResponse(body: ReadableStream | null, gzip: boolean, status = 200) {
  const headers = new Headers(TILE_HEADERS);
  // The runtime gzips the body. Cloudflare does not compress MVT by itself.
  if (body && gzip) headers.set("content-encoding", "gzip");
  return new Response(body, { status, headers });
}

/** GET /tiles/{z}/{x}/{y}.mvt from the edge cache, else R2. A tile R2 lacks is copied on first use. */
export async function serveTile(
  request: Request,
  env: Env,
  url: URL,
  ctx: ExecutionContext,
): Promise<Response> {
  const match = TILE_PATH.exec(url.pathname);
  if (!match) return new Response("Not found.", { status: 404 });
  const [z, x, y] = match.slice(1).map(Number) as [number, number, number];
  const key = r2Key(z, x, y);
  // Outside the area MapLibre asks for no tiles (source bounds), so answer with an empty tile.
  if (!inArea.has(key)) return tileResponse(null, false, 204);

  // The edge cache holds plain MVT, and each response gzips it again. A cached encoded response
  // comes back as gzip bytes without its content-encoding header.
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return tileResponse(cached.body, true);

  let object = await env.TILES.get(key);
  if (!object) {
    // A new deployment or a fresh local R2: fill the tile from the newest build.
    await copyTile(env, await latestBuild(Date.now()), z, x, y);
    object = await env.TILES.get(key);
    if (!object) throw new Error(`Tile ${key} is missing after copy.`);
  }
  const body = object.size ? object.body : null;
  if (!body) return tileResponse(null, false);
  const [sent, kept] = body.tee();
  ctx.waitUntil(cache.put(request, tileResponse(kept, false)));
  return tileResponse(sent, true);
}
