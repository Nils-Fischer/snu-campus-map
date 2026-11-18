import raw from "./data/places.json";

import type { GlyphKey } from "./icons";

export type GroupKey = "b" | "cafe" | "food" | "eat" | "study" | "shop" | "sport";

export type Group = {
  key: GroupKey;
  label: string;
  /** Singular noun for one place in this group. */
  one: string;
  /** Marker colour. White glyphs on it must stay legible. */
  color: string;
  glyph: GlyphKey;
  cats?: string[];
};

export type Place = {
  id: string;
  kind: "building" | "spot";
  group: GroupKey;
  name: string;
  en?: string;
  ko?: string;
  n?: string;
  lat: number;
  lon: number;
  glyph: GlyphKey;
  /** Map position, spread apart when several places share one source point. */
  mapLat: number;
  mapLon: number;
  t?: string;
  c?: string;
  f?: string;
  photo?: string;
  phone?: string;
  ac?: number;
  /** Hours on weekdays, Saturday and Sunday/holidays. Normalized English, or raw Korean text. */
  wd?: string;
  sa?: string;
  su?: string;
  /** Hours during university vacations, if they differ. */
  vac?: { wd?: string; sa?: string; su?: string };
  /** Hours notes in English. */
  note?: string;
  /** Raw Korean hours notes, when no English translation exists yet. */
  hn?: string;
  /** Photo author (Google Places photos only), with a link to their profile. */
  pa?: string;
  pu?: string;
  seats?: number;
  st?: string;
  web?: string;
};

export const GROUPS: Group[] = [
  { key: "b", label: "Buildings", one: "Building", color: "#3d4db7", glyph: "college" },
  { key: "cafe", label: "Cafés", one: "Café", color: "#a35a26", glyph: "cafe", cats: ["cafe"] },
  { key: "food", label: "Cafeterias", one: "Cafeteria", color: "#d4402c", glyph: "restaurant" },
  {
    key: "eat",
    label: "Restaurants",
    one: "Restaurant",
    color: "#e07800",
    glyph: "noodle",
    cats: ["restaurant", "vegetarian_restaurant"],
  },
  {
    key: "study",
    label: "Study spots",
    one: "Study spot",
    color: "#7a48cc",
    glyph: "library",
    cats: ["study_space", "library", "lounge", "computer_room"],
  },
  {
    key: "shop",
    label: "Shops",
    one: "Shop",
    color: "#1c7fc4",
    glyph: "shop",
    cats: ["convenience_store", "bookstore", "stationery", "gift_shop"],
  },
  {
    key: "sport",
    label: "Sports",
    one: "Sports facility",
    color: "#2b8f47",
    glyph: "fitness",
    cats: ["sports"],
  },
];

/**
 * University-run or contracted canteens (구내식당): co-op, dormitory and faculty
 * cafeterias with set menus. Every other `restaurant` or `vegetarian_restaurant`
 * spot is a commercial restaurant and goes to "Restaurants".
 */
const CAFETERIA_IDS = new Set([
  "snu_amenity:42", // 학생회관식당 1F
  "snu_amenity:588", // 학생회관식당 B1
  "snu_amenity:43", // 3식당
  "snu_amenity:542", // 전망대 3식당 4F
  "snu_amenity:44", // 기숙사식당 919A
  "venue:6f26315f29e111ad", // 기숙사식당 919
  "venue:55d17c3903d865f3", // 생활관식당 900
  "snu_amenity:45", // 자하연식당 2F
  "snu_amenity:589", // 자하연식당 3F
  "snu_amenity:46", // 302동식당
  "venue:b6b49261c32dde2c", // 301동식당 1F
  "venue:657d00b859e3a7ae", // 301동식당 B1
  "snu_amenity:48", // 동원관식당
  "snu_amenity:50", // 두레미담 75-1 (co-op buffet)
  "snu_amenity:585", // 두레미담 76 (co-op buffet)
  "snu_amenity:52", // 예술계식당 (아름드리)
  "venue:5718380fe6444778", // 예술계 아름드리 식당
  "snu_amenity:67", // 공간 = 공대간이식당 30-2
  "venue:0820e4c42c9925e3", // 공대간이식당 30-2
  "snu_amenity:69", // 교수회관식당 (한식)
  "snu_amenity:70", // 교수회관식당 (양식)
  "snu_amenity:62", // 아워홈 식당 901
  "snu_amenity:63", // 웰스토리 940
  "venue:3cf4f70dc9035da9", // 연구공원 구내식당 940
  "snu_amenity:66", // 웰스토리 220
  "venue:b68ad5cdf5dafa5b", // 220동식당
]);

export const GROUP_BY_KEY = Object.fromEntries(GROUPS.map((g) => [g.key, g])) as Record<
  GroupKey,
  Group
>;

const CATEGORY_LABEL: Record<string, string> = {
  cafe: "Café",
  restaurant: "Restaurant",
  vegetarian_restaurant: "Vegetarian restaurant",
  study_space: "Study space",
  library: "Library",
  lounge: "Lounge",
  computer_room: "Computer room",
  convenience_store: "Convenience store",
  bookstore: "Bookstore",
  stationery: "Stationery",
  gift_shop: "Gift shop",
  sports: "Sports facility",
};

export const BUILDING_TYPE: Record<string, string> = {
  residential_building: "Residence",
  storage_building: "Storage",
  utility_building: "Utility",
};

export const STATUS_LABEL: Record<string, string> = {
  closure_announced: "Closure announced",
  closure_claim: "Reported closed",
  reopening_announced: "Reopening announced",
  opening_announced: "Newly opened",
  historical_opening_announcement: "Opening notice is old",
};

const groupOfCategory: Record<string, GroupKey> = {};
for (const g of GROUPS) for (const c of g.cats ?? []) groupOfCategory[c] = g.key;

const spotGroup = (id: string, category?: string): GroupKey =>
  CAFETERIA_IDS.has(id) ? "food" : (groupOfCategory[category ?? ""] ?? "shop");

const spotGlyph = (group: GroupKey, category?: string): GlyphKey =>
  category === "convenience_store" ? "convenience" : GROUP_BY_KEY[group].glyph;

/** What kind of place this is, in a few words. */
export const kindLabel = (p: Place): string =>
  p.kind === "building"
    ? (p.t && BUILDING_TYPE[p.t]) || "Building"
    : p.group === "food"
      ? "Cafeteria"
      : (p.c && CATEGORY_LABEL[p.c]) || GROUP_BY_KEY[p.group].one;

type RawRecord = Omit<Place, "kind" | "group" | "name" | "glyph" | "mapLat" | "mapLon">;
const source = raw as { buildings: RawRecord[]; spots: RawRecord[] };

export const PLACES: Place[] = [
  ...source.buildings.map((b) => ({
    ...b,
    kind: "building" as const,
    group: "b" as const,
    glyph: "college" as const,
    name: b.en || b.ko || b.id,
    mapLat: b.lat,
    mapLon: b.lon,
  })),
  ...source.spots.map((s) => {
    const group = spotGroup(s.id, s.c);
    return {
      ...s,
      kind: "spot" as const,
      group,
      glyph: spotGlyph(group, s.c),
      name: s.en || s.ko || s.id,
      mapLat: s.lat,
      mapLon: s.lon,
    };
  }),
];

// Many spots use their building's point. Arrange them in a small ring around it.
const METRES_PER_DEG_LAT = 111_320;
const stacks = new Map<string, Place[]>();
for (const p of PLACES) {
  if (p.kind !== "spot") continue;
  const key = `${p.lat},${p.lon}`;
  stacks.set(key, [...(stacks.get(key) ?? []), p]);
}
const buildingPoints = new Set(
  PLACES.filter((p) => p.kind === "building").map((p) => `${p.lat},${p.lon}`),
);
for (const [key, list] of stacks) {
  if (list.length === 1 && !buildingPoints.has(key)) continue;
  const radius = 9 + Math.min(list.length, 12) * 1.2;
  list.forEach((p, i) => {
    const angle = -Math.PI / 2 + (i / list.length) * Math.PI * 2;
    p.mapLat = p.lat - (Math.sin(angle) * radius) / METRES_PER_DEG_LAT;
    p.mapLon =
      p.lon + (Math.cos(angle) * radius) / (METRES_PER_DEG_LAT * Math.cos((p.lat * Math.PI) / 180));
  });
}

const naturalKey = (n?: string): [number, string] => {
  const m = /^(\d+)(.*)$/.exec(n ?? "");
  return m ? [Number(m[1]), m[2]] : [Number.MAX_SAFE_INTEGER, n ?? ""];
};

function compareByNumber(a: Place, b: Place): number {
  const [x, xs] = naturalKey(a.n);
  const [y, ys] = naturalKey(b.n);
  return x - y || xs.localeCompare(ys) || a.name.localeCompare(b.name);
}

PLACES.sort(compareByNumber);

export const PLACE_BY_ID = new Map(PLACES.map((p) => [p.id, p]));
const BUILDING_BY_NUMBER = new Map(
  PLACES.filter((p) => p.kind === "building").map((p) => [p.n, p]),
);

export function parentBuilding(place: Place) {
  return place.kind === "spot" && place.n ? BUILDING_BY_NUMBER.get(place.n) : undefined;
}

export function spotsInBuilding(number: Place["n"]) {
  return number ? PLACES.filter((p) => p.kind === "spot" && p.n === number) : [];
}

export function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dy = (lat2 - lat1) * METRES_PER_DEG_LAT;
  const dx = (lon2 - lon1) * METRES_PER_DEG_LAT * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dx, dy);
}
