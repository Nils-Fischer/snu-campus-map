/* The address bar holds the view, so a link or a reload opens the same place.
   - /b/63            building 63
   - /p/venue:510e…   any other place, by id
   - /?g=food&f=todo&q=cafe   the list: group, filter and search
   Default values are left out, so the plain list stays at "/". */
import type { Filter } from "./checklist";
import { GROUP_BY_KEY, PLACE_BY_ID, placeId, type GroupKey } from "./data";

type View = { place: string | null; group: GroupKey; filter: Filter; query: string };

export function placeTitle(id?: string | null) {
  const place = id ? PLACE_BY_ID.get(id) : undefined;
  return place ? `${place.name} · Gwanak Passport` : "Gwanak Passport";
}

const BUILDING = "gwanak:";
const DEFAULT_GROUP: GroupKey = "b";
const FILTERS = new Set<string>(["all", "todo", "done", "fav"] satisfies Filter[]);

export function readHref(href: string): {
  place: string | null;
  group?: GroupKey;
  filter?: Filter;
  query?: string;
} {
  const url = new URL(href, "https://gwanak.invalid");
  let place: string | null = null;
  const match = /^\/([bp])\/([^/]+)\/?$/.exec(url.pathname);
  if (match) {
    try {
      const raw = decodeURIComponent(match[2]);
      const id = match[1] === "b" ? BUILDING + raw : raw;
      place = placeId(id) ?? null;
    } catch {
      // A broken link opens the list.
    }
  }
  const g = url.searchParams.get("g");
  const f = url.searchParams.get("f");
  const q = url.searchParams.get("q")?.trim();
  return {
    place,
    group: g && Object.hasOwn(GROUP_BY_KEY, g) ? (g as GroupKey) : undefined,
    filter: f && FILTERS.has(f) ? (f as Filter) : undefined,
    query: q || undefined,
  };
}

/** The path and query preserve the view across reloads and history navigation. */
export function viewHref({ place, group, filter, query }: View): string {
  let path = "/";
  if (place) {
    path = encodeURI(
      place.startsWith(BUILDING) ? `/b/${place.slice(BUILDING.length)}` : `/p/${place}`,
    );
  }
  const params = new URLSearchParams();
  const defaultGroup = (place && PLACE_BY_ID.get(place)?.group) || DEFAULT_GROUP;
  if (group !== defaultGroup) params.set("g", group);
  if (filter !== "all") params.set("f", filter);
  if (query) params.set("q", query);
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
