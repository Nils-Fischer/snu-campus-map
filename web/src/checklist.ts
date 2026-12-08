import {
  GROUPS,
  PLACES,
  buildingSpotCount,
  distanceMetres,
  isLandmark,
  isUtilityBuilding,
  kindLabel,
} from "./data";
import type { GroupKey, Place, ViewKey } from "./data";
import { openStatus } from "./hours";
import { LANGS, MESSAGES } from "./i18n";
import type { Lang } from "./i18n";
import type { Mark } from "./store";

export const FILTERS = ["all", "todo", "done", "fav"] as const;

export type Filter = (typeof FILTERS)[number];

/** "To visit" or "가 볼 곳". */
export function filterLabel(filter: Filter, lang: Lang): string {
  const t = MESSAGES[lang];
  return { all: t.filterAll, todo: t.filterTodo, done: t.filterDone, fav: t.filterFav }[filter];
}
export type Position = { lat: number; lon: number };
export type Marks = Readonly<Record<string, Mark | undefined>>;
/** Live opening state for a spot: 1 = open/closing soon, -1 = closed, 0 = unknown or building. */
export type OpenCode = -1 | 0 | 1;

export type ExploreSectionAction =
  | { label: string; kind: "open" }
  | { label: string; kind: "group"; group: GroupKey };

export type ExploreSection = {
  id: string;
  title: string;
  places: Place[];
  action?: ExploreSectionAction;
};

const placesByGroup = new Map<ViewKey, Place[]>([
  ["all", PLACES],
  ...GROUPS.map(({ key }) => [key, PLACES.filter((p) => p.group === key)] as const),
]);
// Both languages, so "cafe" and "카페" each find cafés whichever language shows.
const searchById = new Map(
  PLACES.map((p) => [
    p.id,
    [
      p.name,
      p.ko,
      p.en,
      p.n,
      p.n && `${p.n}동`,
      ...LANGS.flatMap((lang) => [kindLabel(p, lang), MESSAGES[lang].group[p.group]]),
    ]
      .filter(Boolean)
      .join("\n")
      .toLowerCase(),
  ]),
);

export function openStateMap(now: Date): ReadonlyMap<string, OpenCode> {
  const map = new Map<string, OpenCode>();
  for (const p of PLACES) {
    if (p.kind !== "spot" || p.st) continue;
    const status = openStatus(p, now, "en");
    if (!status) continue;
    map.set(p.id, status.tone === "closed" ? -1 : 1);
  }
  return map;
}

/** Prominence rank in Explore (lower wins map collisions and floats higher in lists). */
export function exploreRank(p: Place, mark: Mark | undefined, open: OpenCode): number {
  if (mark?.s) return 1;
  if (p.kind === "spot") {
    const computer = p.c === "computer_room";
    const service = p.group === "service";
    const primary =
      p.group === "cafe" ||
      p.group === "food" ||
      p.group === "eat" ||
      (p.group === "study" && !computer);
    if (open === 1) return primary ? 2 : computer ? 8 : service ? 5 : 4;
    if (open === 0) return primary ? 5 : computer || service ? 8 : 6;
    return primary ? 7 : 9;
  }
  if (isLandmark(p)) return 3;
  if (isUtilityBuilding(p)) return 15;
  if (buildingSpotCount(p) >= 3) return 10;
  if (p.t === "residential_building") return 12;
  return 11;
}

export function groupProgress(group: ViewKey, marks: Marks) {
  const places = placesByGroup.get(group) ?? [];
  let visited = 0;
  let stars = 0;
  for (const { id } of places) {
    if (marks[id]?.v) visited++;
    if (marks[id]?.s) stars++;
  }
  return { total: places.length, visited, stars };
}

function searchScore(p: Place, query: string): number {
  const n = p.n?.toLowerCase();
  if (n && (n === query || `${n}동` === query)) return p.kind === "building" ? 0 : 1;
  const name = p.name.toLowerCase();
  const ko = p.ko?.toLowerCase() ?? "";
  if (name.startsWith(query) || ko.startsWith(query)) return 2;
  if (p.kind === "spot" || isLandmark(p)) return 3;
  return isUtilityBuilding(p) ? 5 : 4;
}

export function visiblePlaces(
  group: ViewKey,
  filter: Filter,
  query: string,
  marks: Marks,
  openOnly = false,
  openState?: ReadonlyMap<string, OpenCode>,
) {
  const filterOpen = openOnly && group !== "b";
  const hideUtility = group === "all" && !query && filter === "all" && !filterOpen;
  const matched = (placesByGroup.get(group) ?? []).filter((place) => {
    const { id } = place;
    if (hideUtility && isUtilityBuilding(place) && !marks[id]?.s) return false;
    if (filter === "todo" && marks[id]?.v) return false;
    if (filter === "done" && !marks[id]?.v) return false;
    if (filter === "fav" && !marks[id]?.s) return false;
    if (filterOpen && openState?.get(id) !== 1) return false;
    return (
      !query ||
      searchById.get(id)?.includes(query) ||
      marks[id]?.note?.toLowerCase().includes(query)
    );
  });
  if (group !== "all") return matched;
  return matched.toSorted((a, b) => {
    if (query) {
      const diff = searchScore(a, query) - searchScore(b, query);
      if (diff) return diff;
    }
    const ra = exploreRank(a, marks[a.id], openState?.get(a.id) ?? 0);
    const rb = exploreRank(b, marks[b.id], openState?.get(b.id) ?? 0);
    return (
      ra - rb ||
      Number(Boolean(marks[a.id]?.v)) - Number(Boolean(marks[b.id]?.v)) ||
      a.name.localeCompare(b.name)
    );
  });
}

/** Pick a balanced mix of spots across categories, preserving order within each category. */
function pickDiverse(candidates: readonly Place[], limit: number): Place[] {
  const order: GroupKey[] = ["cafe", "food", "eat", "study", "cvs", "sport", "shop", "service"];
  const buckets = new Map<GroupKey, Place[]>();
  for (const key of order) buckets.set(key, []);
  for (const p of candidates) buckets.get(p.group)?.push(p);
  const picked: Place[] = [];
  let added = true;
  while (picked.length < limit && added) {
    added = false;
    for (const key of order) {
      const next = buckets.get(key)?.shift();
      if (!next) continue;
      picked.push(next);
      added = true;
      if (picked.length >= limit) break;
    }
  }
  return picked;
}

/** Curated sections for the default Explore sheet (when no search, filter, or distance sort is active). */
export function exploreSections(
  places: readonly Place[],
  marks: Marks,
  openState: ReadonlyMap<string, OpenCode>,
  lang: Lang,
): ExploreSection[] {
  const t = MESSAGES[lang];
  const used = new Set<string>();
  const sections: ExploreSection[] = [];

  const favourites = places
    .filter((p) => marks[p.id]?.s)
    .toSorted(
      (a, b) =>
        (openState.get(b.id) ?? 0) - (openState.get(a.id) ?? 0) || a.name.localeCompare(b.name),
    );
  if (favourites.length) {
    sections.push({ id: "fav", title: t.secFav, places: favourites });
    for (const p of favourites) used.add(p.id);
  }

  const allOpen = places.filter((p) => p.kind === "spot" && openState.get(p.id) === 1);
  const openCandidates = allOpen
    .filter((p) => !used.has(p.id) && p.c !== "computer_room")
    .toSorted(
      (a, b) =>
        Number(Boolean(marks[a.id]?.v)) - Number(Boolean(marks[b.id]?.v)) ||
        exploreRank(a, marks[a.id], 1) - exploreRank(b, marks[b.id], 1) ||
        a.name.localeCompare(b.name),
    );
  const openPicked = pickDiverse(openCandidates, 8);
  if (openPicked.length) {
    sections.push({
      id: "open",
      title: t.secOpen,
      places: openPicked,
      ...(allOpen.length > openPicked.length
        ? { action: { label: t.seeAll(allOpen.length), kind: "open" as const } }
        : {}),
    });
    for (const p of openPicked) used.add(p.id);
  }

  const landmarks = places
    .filter(
      (p) =>
        p.kind === "building" && !used.has(p.id) && (isLandmark(p) || buildingSpotCount(p) >= 4),
    )
    .toSorted(
      (a, b) =>
        Number(isLandmark(b)) - Number(isLandmark(a)) ||
        buildingSpotCount(b) - buildingSpotCount(a) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 14);
  if (landmarks.length) {
    sections.push({
      id: "landmarks",
      title: t.secLandmarks,
      places: landmarks,
      action: { label: t.allBuildings, kind: "group", group: "b" },
    });
    for (const p of landmarks) used.add(p.id);
  }

  const spotCandidates = places
    .filter((p) => p.kind === "spot" && !used.has(p.id) && p.c !== "computer_room")
    .toSorted(
      (a, b) =>
        exploreRank(a, marks[a.id], openState.get(a.id) ?? 0) -
          exploreRank(b, marks[b.id], openState.get(b.id) ?? 0) ||
        Number(Boolean(marks[a.id]?.v)) - Number(Boolean(marks[b.id]?.v)) ||
        a.name.localeCompare(b.name),
    );
  const aroundCampus = pickDiverse(spotCandidates, 20);
  if (aroundCampus.length) {
    sections.push({
      id: "spots",
      title: t.secSpots,
      places: aroundCampus,
    });
  }

  return sections;
}

export const metresFrom = (here: Position, place: Place) =>
  distanceMetres(here.lat, here.lon, place.lat, place.lon);

export const distanceLabel = (d: number) =>
  d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;

/** Floors such as "1, B1" as "1F, B1" or "1층, 지하 1층". */
export const floorLabel = (f: string, lang: Lang) =>
  f
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => (/^B/i.test(x) ? MESSAGES[lang].basement(x) : MESSAGES[lang].floor(x)))
    .join(", ");

/** "Building 63, 1F" or "63동 1층". */
export const whereLabel = (p: Pick<Place, "n" | "f">, lang: Lang) =>
  [p.n && MESSAGES[lang].buildingN(p.n), p.f && floorLabel(p.f, lang)]
    .filter(Boolean)
    .join(lang === "ko" ? " " : ", ");
