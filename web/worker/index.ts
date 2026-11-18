interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  SYNC_KEY: string;
}

type MarkRow = { id: string; visited_at: string | null; favorite: number; note: string | null };
type Mark = { v?: true; vAt?: string; s?: true; note?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const encoder = new TextEncoder();

function authorized(request: Request, env: Env): boolean {
  const header = request.headers.get("authorization") ?? "";
  const given = encoder.encode(header.replace(/^Bearer /, ""));
  const expected = encoder.encode(env.SYNC_KEY ?? "");
  if (!env.SYNC_KEY || given.byteLength !== expected.byteLength) return false;
  return crypto.subtle.timingSafeEqual(given, expected);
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

async function listMarks(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, visited_at, favorite, note FROM marks",
  ).all<MarkRow>();
  return json({ marks: Object.fromEntries(results.map((row) => [row.id, toMark(row)])) });
}

async function putMark(id: string, request: Request, env: Env): Promise<Response> {
  if (!id || id.length > 200) return json({ error: "Place id is missing or too long." }, 400);
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return json({ error: "Body must be JSON." }, 400);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return json({ error: "Body must be a JSON object." }, 400);
  const body = value as Record<string, unknown>;
  if (body.v && body.vAt != null && typeof body.vAt !== "string")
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
    await env.DB.prepare("DELETE FROM marks WHERE id = ?").bind(id).run();
    return json({ id, mark: {} });
  }
  await env.DB.prepare(
    `INSERT INTO marks (id, visited_at, favorite, note, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(id) DO UPDATE SET visited_at = ?2, favorite = ?3, note = ?4, updated_at = ?5`,
  )
    .bind(id, visitedAt, favorite, note, new Date().toISOString())
    .run();
  return json({ id, mark: toMark({ id, visited_at: visitedAt, favorite, note }) });
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!authorized(request, env)) return json({ error: "The sync key is missing or wrong." }, 401);

    if (url.pathname === "/api/marks" && request.method === "GET") return listMarks(env);
    const match = /^\/api\/marks\/(.+)$/.exec(url.pathname);
    if (match && request.method === "PUT") {
      let id: string;
      try {
        id = decodeURIComponent(match[1]);
      } catch {
        return json({ error: "Place id has invalid encoding." }, 400);
      }
      return putMark(id, request, env);
    }
    return json({ error: "Not found." }, 404);
  },
} satisfies ExportedHandler<Env>;
