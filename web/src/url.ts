/* The address bar holds the view, so a link or a reload opens the same place.
   - /b/63              building 63
   - /p/venue:510e…     any other place, by id
   - /?g=food&q=cafe    the list: group and search
   Default values are left out, so the plain list stays at "/". */
import { PLACE_BY_ID, VIEW_BY_KEY, placeId, placeName } from "./data";
import type { ViewKey } from "./data";
import { MESSAGES } from "./i18n";
import type { Lang } from "./i18n";

type View = {
  place: string | null;
  group: ViewKey;
  query: string;
  openOnly?: boolean;
};

export function placeTitle(id: string | null | undefined, lang: Lang) {
  const place = id ? PLACE_BY_ID.get(id) : undefined;
  const app = MESSAGES[lang].appName;
  return place ? `${placeName(place, lang)} · ${app}` : app;
}

const BUILDING = "gwanak:";
const DEFAULT_GROUP: ViewKey = "all";

export function readHref(href: string): {
  place: string | null;
  group?: ViewKey;
  query?: string;
  openOnly?: boolean;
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
  const q = url.searchParams.get("q")?.trim();
  const open = url.searchParams.get("open");
  return {
    place,
    group: g && Object.hasOwn(VIEW_BY_KEY, g) ? (g as ViewKey) : undefined,
    query: q || undefined,
    openOnly: open === "1" || open === "true" ? true : undefined,
  };
}

/** The path and query preserve the view across reloads and history navigation. */
export function viewHref({ place, group, query, openOnly }: View): string {
  let path = "/";
  if (place) {
    path = encodeURI(
      place.startsWith(BUILDING) ? `/b/${place.slice(BUILDING.length)}` : `/p/${place}`,
    );
  }
  const params = new URLSearchParams();
  if (group !== DEFAULT_GROUP) params.set("g", group);
  if (openOnly && group !== "b") params.set("open", "1");
  if (query) params.set("q", query);
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
