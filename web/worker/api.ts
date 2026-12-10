import type { Env } from "./env";
import { seoulDate } from "./menus";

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
    const day = days.get(row.date) ?? {
      date: row.date,
      breakfast: null,
      lunch: null,
      dinner: null,
    };
    day[row.meal] = meal;
    days.set(row.date, day);
  }
  const en = Object.fromEntries(
    (names.results as { ko: string; en: string }[]).map((row) => [row.ko, row.en]),
  );
  return json({ today, days: [...days.values()], en }, 200, "public, max-age=300");
}

export async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/menus" && request.method === "GET")
    return placeMenus(env, url.searchParams.get("place"));

  return json({ error: "Not found." }, 404);
}
