import { GROUPS, PLACES, distanceMetres, kindLabel, type GroupKey, type Place } from "./data";
import type { Mark } from "./store";

export const FILTERS = [
  ["all", "All"],
  ["todo", "To visit"],
  ["done", "Visited"],
  ["fav", "Favourites"],
] as const;

export type Filter = (typeof FILTERS)[number][0];
export type Position = { lat: number; lon: number };
export type Marks = Readonly<Record<string, Mark | undefined>>;

const placesByGroup = new Map(
  GROUPS.map(({ key }) => [key, PLACES.filter((p) => p.group === key)]),
);
const searchById = new Map(
  PLACES.map((p) => [
    p.id,
    [p.name, p.ko, p.en, p.n, p.n && `${p.n}동`, kindLabel(p)]
      .filter(Boolean)
      .join("\n")
      .toLowerCase(),
  ]),
);

export function groupProgress(group: GroupKey, marks: Marks) {
  const places = placesByGroup.get(group)!;
  let visited = 0;
  let stars = 0;
  for (const { id } of places) {
    if (marks[id]?.v) visited++;
    if (marks[id]?.s) stars++;
  }
  return { total: places.length, visited, stars };
}

export function visiblePlaces(group: GroupKey, filter: Filter, query: string, marks: Marks) {
  return placesByGroup.get(group)!.filter(({ id }) => {
    if (filter === "todo" && marks[id]?.v) return false;
    if (filter === "done" && !marks[id]?.v) return false;
    if (filter === "fav" && !marks[id]?.s) return false;
    return (
      !query ||
      searchById.get(id)!.includes(query) ||
      marks[id]?.note?.toLowerCase().includes(query)
    );
  });
}

export const metresFrom = (here: Position, place: Place) =>
  distanceMetres(here.lat, here.lon, place.lat, place.lon);

export const distanceLabel = (d: number) =>
  d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;

const floorLabel = (f: string) =>
  f
    .split(", ")
    .map((x) => (/^B/i.test(x) ? x.toUpperCase() : `${x}F`))
    .join(", ");

export const whereLabel = (p: Place) =>
  [p.n && `Building ${p.n}`, p.f && floorLabel(p.f)].filter(Boolean).join(", ");
