import { auth, userId } from "./auth";
import type { Env } from "./auth";
import { seoulDate } from "./menus";

type MarkRow = { id: string; visited_at: string | null; favorite: number; note: string | null };
type Mark = { v?: true; vAt?: string; s?: true; note?: string };
type PhotoRow = {
  id: string;
  place_id: string;
  r2_key: string;
  width: number;
  height: number;
  created_at: string;
};

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_PHOTO_SIDE = 4096;

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache },
  });

const validPlaceId = (id: string | null): id is string => Boolean(id && id.length <= 200);

type MenuRow = { date: string; meal: "breakfast" | "lunch" | "dinner"; data_json: string };
type MenuDay = { date: string; breakfast: unknown; lunch: unknown; dinner: unknown };

// Shops with a fixed menu: when future cells on the Co-op page are still blank, use the last scraped day.
const FIXED_MENU_PLACES = new Set([
  "snu_amenity:66",
  "snu_amenity:67",
  "snu_amenity:840",
  "venue:245538bd3ffd4b66",
]);
const MENU_START_DATE = `COALESCE(
  (SELECT min(date) FROM menus WHERE place_id = ?1 AND date >= ?2 AND data_json <> 'null'),
  CASE WHEN ?3 THEN (SELECT max(date) FROM menus WHERE place_id = ?1 AND data_json <> 'null') ELSE ?2 END
)`;

/** The place's menus from today on, by day, with English for each Korean text that has one. */
async function placeMenus(env: Env, place: string | null): Promise<Response> {
  if (!validPlaceId(place)) return json({ error: "Place id is missing or too long." }, 400);
  const today = seoulDate();
  const fixed = FIXED_MENU_PLACES.has(place) ? 1 : 0;
  const [menus, names] = await env.DB.batch([
    env.DB.prepare(
      `SELECT date, meal, data_json FROM menus WHERE place_id = ?1 AND date >= ${MENU_START_DATE} ORDER BY date`,
    ).bind(place, today, fixed),
    env.DB.prepare(`
      SELECT ko, en FROM dish_names WHERE ko IN (
        SELECT t.value FROM menus m, json_tree(m.data_json) t
        WHERE m.place_id = ?1 AND m.date >= ${MENU_START_DATE} AND t.type = 'text')`).bind(
      place,
      today,
      fixed,
    ),
  ]);
  // A day is listed when the page has something for one of its meals.
  const days = new Map<string, MenuDay>();
  for (const row of menus.results as MenuRow[]) {
    const meal: unknown = JSON.parse(row.data_json);
    if (!meal) continue;
    const day = days.get(row.date) ?? { date: row.date, breakfast: null, lunch: null, dinner: null };
    day[row.meal] = meal;
    days.set(row.date, day);
  }
  const en = Object.fromEntries(
    (names.results as { ko: string; en: string }[]).map((row) => [row.ko, row.en]),
  );
  return json({ today, days: [...days.values()], en }, 200, "public, max-age=300");
}

function toMark(row: MarkRow): Mark {
  const mark: Mark = {};
  if (row.visited_at) {
    mark.v = true;
    mark.vAt = row.visited_at;
  }
  if (row.favorite) mark.s = true;
  if (row.note) mark.note = row.note;
  return mark;
}

async function listMarks(env: Env, user: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, visited_at, favorite, note FROM marks WHERE user_id = ?",
  )
    .bind(user)
    .all<MarkRow>();
  return json({ marks: Object.fromEntries(results.map((row) => [row.id, toMark(row)])) });
}

async function putMark(id: string, request: Request, env: Env, user: string): Promise<Response> {
  if (!validPlaceId(id)) return json({ error: "Place id is missing or too long." }, 400);
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return json({ error: "Body must be JSON." }, 400);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return json({ error: "Body must be a JSON object." }, 400);
  const body = value as Record<string, unknown>;
  if (body.v && body.vAt !== null && body.vAt !== undefined && typeof body.vAt !== "string")
    return json({ error: "vAt must be an ISO date." }, 400);
  const visitedAt = body.v
    ? typeof body.vAt === "string"
      ? body.vAt
      : new Date().toISOString()
    : null;
  if (visitedAt && Number.isNaN(Date.parse(visitedAt))) {
    return json({ error: "vAt must be an ISO date." }, 400);
  }
  const favorite = body.s ? 1 : 0;
  const note = typeof body.note === "string" && body.note.trim() ? body.note.slice(0, 4000) : null;

  if (!visitedAt && !favorite && !note) {
    await env.DB.prepare("DELETE FROM marks WHERE user_id = ? AND id = ?").bind(user, id).run();
    return json({ id, mark: {} });
  }
  await env.DB.prepare(
    `INSERT INTO marks (user_id, id, visited_at, favorite, note, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(user_id, id) DO UPDATE SET visited_at = ?3, favorite = ?4, note = ?5, updated_at = ?6`,
  )
    .bind(user, id, visitedAt, favorite, note, new Date().toISOString())
    .run();
  return json({ id, mark: toMark({ id, visited_at: visitedAt, favorite, note }) });
}

const photoJson = (row: PhotoRow) => ({
  id: row.id,
  place: row.place_id,
  w: row.width,
  h: row.height,
  at: row.created_at,
});

async function listPhotos(env: Env, user: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM photos WHERE user_id = ? ORDER BY created_at",
  )
    .bind(user)
    .all<PhotoRow>();
  return json({ photos: results.map(photoJson) });
}

/** The image type from the first bytes, so the bucket only holds WebP or JPEG. */
function imageType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** The request body, or null as soon as it grows past `limit` bytes. */
async function readLimited(request: Request, limit: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // workers-types types every request body as ReadableStream<any>. Its chunks are bytes.
  // oxlint-disable-next-line typescript/no-unsafe-assignment
  const reader: ReadableStreamDefaultReader<Uint8Array> = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function uploadPhoto(request: Request, url: URL, env: Env, user: string) {
  const place = url.searchParams.get("place");
  const width = Number(url.searchParams.get("w"));
  const height = Number(url.searchParams.get("h"));
  if (!validPlaceId(place)) return json({ error: "Place id is missing or too long." }, 400);
  const side = (n: number) => Number.isInteger(n) && n > 0 && n <= MAX_PHOTO_SIDE;
  if (!side(width) || !side(height)) return json({ error: "Width or height is wrong." }, 400);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES)
    return json({ error: "The photo is too large." }, 413);
  const bytes = await readLimited(request, MAX_PHOTO_BYTES);
  if (!bytes) return json({ error: "The photo is too large." }, 413);
  const type = imageType(bytes);
  if (!type) return json({ error: "The photo must be WebP or JPEG." }, 415);

  const row: PhotoRow = {
    id: crypto.randomUUID(),
    place_id: place,
    r2_key: "",
    width,
    height,
    created_at: new Date().toISOString(),
  };
  row.r2_key = `${user}/${row.id}.${type === "image/webp" ? "webp" : "jpg"}`;
  await env.PHOTOS.put(row.r2_key, bytes, { httpMetadata: { contentType: type } });
  try {
    await env.DB.prepare(
      `INSERT INTO photos (id, user_id, place_id, r2_key, width, height, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(row.id, user, row.place_id, row.r2_key, width, height, row.created_at)
      .run();
  } catch (error) {
    await env.PHOTOS.delete(row.r2_key);
    throw error;
  }
  return json({ photo: photoJson(row) }, 201);
}

async function ownPhoto(env: Env, user: string, id: string) {
  return env.DB.prepare("SELECT * FROM photos WHERE id = ? AND user_id = ?")
    .bind(id, user)
    .first<PhotoRow>();
}

async function servePhoto(request: Request, env: Env, user: string, id: string) {
  const row = await ownPhoto(env, user, id);
  if (!row) return json({ error: "Not found." }, 404);
  // A photo never changes, so its id is a strong ETag.
  const etag = `"${row.id}"`;
  const headers = new Headers({
    "cache-control": "private, max-age=31536000, immutable",
    etag,
    vary: "Cookie",
  });
  if (request.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });
  const object = await env.PHOTOS.get(row.r2_key);
  if (!object) return json({ error: "Not found." }, 404);
  headers.set("content-type", object.httpMetadata?.contentType ?? "image/webp");
  headers.set("content-length", String(object.size));
  return new Response(object.body, { headers });
}

async function deletePhoto(env: Env, user: string, id: string) {
  const row = await ownPhoto(env, user, id);
  if (!row) return json({ error: "Not found." }, 404);
  // Delete the object first: if that fails, the row stays and a retry can find the key.
  await env.PHOTOS.delete(row.r2_key);
  await env.DB.prepare("DELETE FROM photos WHERE id = ? AND user_id = ?").bind(id, user).run();
  return json({ id });
}

function decodedPath(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/menus" && request.method === "GET")
    return placeMenus(env, url.searchParams.get("place"));
  if (url.pathname.startsWith("/api/auth/")) return auth(env).handler(request);

  const user = await userId(request, env);
  if (!user) return json({ error: "Sign in to sync." }, 401);
  const { method } = request;
  const path = url.pathname;

  if (path === "/api/marks" && method === "GET") return listMarks(env, user);
  const mark = /^\/api\/marks\/(.+)$/.exec(path);
  if (mark && method === "PUT") {
    const id = decodedPath(mark[1]);
    if (id === null) return json({ error: "Place id has invalid encoding." }, 400);
    return putMark(id, request, env, user);
  }

  if (path === "/api/photos" && method === "GET") return listPhotos(env, user);
  if (path === "/api/photos" && method === "POST") return uploadPhoto(request, url, env, user);
  const photo = /^\/api\/photos\/([\w-]{1,64})$/.exec(path);
  if (photo && method === "GET") return servePhoto(request, env, user, photo[1]);
  if (photo && method === "DELETE") return deletePhoto(env, user, photo[1]);

  return json({ error: "Not found." }, 404);
}
