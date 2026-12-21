import raw from "@snu-campus-map/data/places.json";

import { MESSAGES, lookup } from "./i18n";
import type { Lang } from "./i18n";
import type { GlyphKey } from "./icons";

export type GroupKey =
  | "b"
  | "cafe"
  | "food"
  | "eat"
  | "study"
  | "cvs"
  | "shop"
  | "service"
  | "sport";
export type ViewKey = "all" | GroupKey;

type View = {
  key: ViewKey;
  /** Marker colour. White glyphs on it must stay legible. */
  color: string;
  glyph: GlyphKey;
};

type Group = {
  key: GroupKey;
  /** Marker colour. White glyphs on it must stay legible. */
  color: string;
  glyph: GlyphKey;
  cats?: string[];
};

export type Place = {
  id: string;
  /** IDs of records merged into this one. Old links may use them. */
  aka?: string[];
  /** Building numbers of wings that belong to this building. */
  parts?: string[];
  /** Naver Maps place ID, if there is a matching listing. */
  naver?: string;
  /** Search term that works better than the default campus query. */
  naverSearch?: string;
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
  /** Hours on weekdays, Saturday and Sunday/holidays. Normalized English, or raw Korean text. */
  wd?: string;
  sa?: string;
  su?: string;
  /** Hours during university vacations, if they differ. */
  vac?: { wd?: string; sa?: string; su?: string };
  /** Hours notes in English. */
  note?: string;
  /** Hours notes in Korean. */
  noteKo?: string;
  /** Photo author (Google Places photos only), with a link to their profile. */
  pa?: string;
  pu?: string;
  seats?: number;
  st?: string;
  web?: string;
};

export const GROUPS: Group[] = [
  { key: "b", color: "#3d4db7", glyph: "college" },
  { key: "cafe", color: "#a35a26", glyph: "cafe", cats: ["cafe"] },
  {
    key: "food",
    color: "#d4402c",
    glyph: "restaurant",
    cats: ["cafeteria"],
  },
  {
    key: "eat",
    color: "#e07800",
    glyph: "noodle",
    cats: ["restaurant"],
  },
  {
    key: "study",
    color: "#7a48cc",
    glyph: "library",
    cats: ["study_space", "library", "lounge", "computer_room"],
  },
  {
    key: "cvs",
    color: "#0d8a7e",
    glyph: "convenience",
    cats: ["convenience_store"],
  },
  {
    key: "shop",
    color: "#1c7fc4",
    glyph: "shop",
    cats: ["bookstore", "stationery", "gift_shop", "optician", "florist", "art_supply", "retail"],
  },
  {
    key: "service",
    color: "#b83276",
    glyph: "service",
    cats: [
      "bank",
      "post_office",
      "pharmacy",
      "health",
      "hospital",
      "copy_shop",
      "service",
      "support_center",
    ],
  },
  {
    key: "sport",
    color: "#2b8f47",
    glyph: "fitness",
    cats: ["sports"],
  },
];

export const GROUP_BY_KEY = Object.fromEntries(GROUPS.map((g) => [g.key, g])) as Record<
  GroupKey,
  Group
>;

const EXPLORE_VIEW: View = {
  key: "all",
  color: "#475569",
  glyph: "compass",
};

export const VIEWS: View[] = [EXPLORE_VIEW, ...GROUPS];

export const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((v) => [v.key, v])) as Record<
  ViewKey,
  View
>;

// Iconic campus landmarks shown by name at overview zoom in Explore, mapped to Maki icons.
const LANDMARK_MAKI: Readonly<Record<string, string>> = {
  "62": "library", // University Library
  "62-1": "library", // Kwanjeong Library
  "63": "college", // Student Center
  "65": "college", // Faculty Club
  "67": "college", // Dure Cultural Center
  "70": "museum", // University Museum
  "71": "fitness-centre", // Gymnasium
  "72": "library", // Law Library
  "73": "college", // University Cultural Center
  "103": "museum", // Kyujanggak Institute for Korean Studies
  "125": "college", // Hoam Faculty House
  "151": "art-gallery", // Museum of Art
  "300": "library", // Ryu Hoi Jin Library
};

/** The name of a place group in the language, such as "Cafés". */
export const groupLabel = (key: ViewKey, lang: Lang): string => MESSAGES[lang].group[key];

/** The type of a residence, storage or utility building, if it has one. */
export const buildingType = (p: Pick<Place, "t">, lang: Lang): string =>
  lookup(MESSAGES[lang].buildingType, p.t) ?? "";

/** A warning about the place's status, such as "Reported closed". */
export const statusLabel = (p: Pick<Place, "st">, lang: Lang): string =>
  p.st ? (lookup(MESSAGES[lang].status, p.st) ?? p.st) : "";

/** The place's name in the language, or in the other language if it has none. */
export const placeName = (p: Pick<Place, "ko" | "en" | "id">, lang: Lang): string =>
  (lang === "ko" ? p.ko || p.en : p.en || p.ko) || p.id;

/** The place's name in the other language, if it differs from the primary name. */
export const altName = (p: Pick<Place, "ko" | "en">, lang: Lang): string =>
  p.ko && p.en && p.ko !== p.en ? (lang === "ko" ? p.en : p.ko) : "";

const groupOfCategory: Record<string, GroupKey> = {};
for (const g of GROUPS) for (const c of g.cats ?? []) groupOfCategory[c] = g.key;

const spotGroup = (category?: string): GroupKey => groupOfCategory[category ?? ""] ?? "shop";

const spotGlyph = (group: GroupKey): GlyphKey => GROUP_BY_KEY[group].glyph;

/** What kind of place this is, in a few words. */
export const kindLabel = (p: Place, lang: Lang): string => {
  const t = MESSAGES[lang];
  return p.kind === "building"
    ? buildingType(p, lang) || t.building
    : lookup(t.category, p.c) || t.groupOne[p.group];
};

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
    const group = spotGroup(s.c);
    return {
      ...s,
      kind: "spot" as const,
      group,
      glyph: spotGlyph(group),
      name: s.en || s.ko || s.id,
      mapLat: s.lat,
      mapLon: s.lon,
    };
  }),
];

// Many spots use their building's point. Arrange them in a small ring around it.
const METRES_PER_DEG_LAT = 111_320;

/** Arrange overlapping points in a small ring of `radius` metres around their shared position. */
export function spreadRing<T extends { lat: number; lon: number; mapLat: number; mapLon: number }>(
  list: readonly T[],
  radius: number,
) {
  list.forEach((item, i) => {
    const angle = -Math.PI / 2 + (i / list.length) * Math.PI * 2;
    item.mapLat = item.lat - (Math.sin(angle) * radius) / METRES_PER_DEG_LAT;
    item.mapLon =
      item.lon +
      (Math.cos(angle) * radius) / (METRES_PER_DEG_LAT * Math.cos((item.lat * Math.PI) / 180));
  });
}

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
  spreadRing(list, 9 + Math.min(list.length, 12) * 1.2);
}

/** The box around every place, which the map frames on first load. */
export const CAMPUS_BOUNDS: [[number, number], [number, number]] = [
  [Math.min(...PLACES.map((p) => p.mapLon)), Math.min(...PLACES.map((p) => p.mapLat))],
  [Math.max(...PLACES.map((p) => p.mapLon)), Math.max(...PLACES.map((p) => p.mapLat))],
];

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
const ALIASES = new Map(PLACES.flatMap((p) => (p.aka ?? []).map((old) => [old, p.id] as const)));
/** The current ID of a place, also for the ID of a record merged into it. */
export const placeId = (id: string) => (PLACE_BY_ID.has(id) ? id : ALIASES.get(id));
const BUILDING_BY_NUMBER = new Map(
  PLACES.filter((p) => p.kind === "building").flatMap((p) =>
    [p.n, ...(p.parts ?? [])].map((n) => [n, p] as const),
  ),
);

export function parentBuilding(place: Place) {
  return place.kind === "spot" && place.n ? BUILDING_BY_NUMBER.get(place.n) : undefined;
}

export function buildingByNumber(number: string | undefined) {
  return number ? BUILDING_BY_NUMBER.get(number) : undefined;
}

export function spotsInBuilding(number: Place["n"]) {
  const building = number ? BUILDING_BY_NUMBER.get(number) : undefined;
  const numbers = new Set(building ? [building.n, ...(building.parts ?? [])] : [number]);
  return number ? PLACES.filter((p) => p.kind === "spot" && numbers.has(p.n)) : [];
}

const BUILDING_SPOT_COUNT = new Map<string, number>();
for (const p of PLACES) {
  if (p.kind !== "spot" || !p.n) continue;
  const b = BUILDING_BY_NUMBER.get(p.n);
  if (b) BUILDING_SPOT_COUNT.set(b.id, (BUILDING_SPOT_COUNT.get(b.id) ?? 0) + 1);
}

/** Number of curated spots located inside this building (including its wings). */
export const buildingSpotCount = (place: Place): number => BUILDING_SPOT_COUNT.get(place.id) ?? 0;

/** True for iconic campus landmarks highlighted by name in Explore. */
export const isLandmark = (place: Place): boolean =>
  place.kind === "building" && Boolean(place.n && Object.hasOwn(LANDMARK_MAKI, place.n));

/** Maki icon for a building in Explore. */
export const buildingMaki = (place: Place): string =>
  (place.n && LANDMARK_MAKI[place.n]) || "college";

/** Maki icon for a spot, with specific icons for services. */
export function spotMaki(place: Place): string {
  switch (place.group) {
    case "cafe":
      return "cafe";
    case "food":
      return "restaurant";
    case "eat":
      return "restaurant-noodle";
    case "study":
      return "library";
    case "cvs":
      return "convenience";
    case "shop":
      return "shop";
    case "sport":
      return "fitness-centre";
    case "service":
      switch (place.c) {
        case "bank":
          return "bank";
        case "post_office":
          return "post";
        case "hospital":
          return place.n === "86" ? "dentist" : place.n === "80" ? "veterinary" : "hospital";
        case "pharmacy":
          return "pharmacy";
        case "health":
          return "hospital";
        case "support_center":
          return "information";
        default:
          return "marker";
      }
    default:
      return "marker";
  }
}

/** True for storage or utility buildings suppressed in the default Explore view. */
export const isUtilityBuilding = (place: Place): boolean =>
  place.kind === "building" && (place.t === "storage_building" || place.t === "utility_building");

export function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dy = (lat2 - lat1) * METRES_PER_DEG_LAT;
  const dx = (lon2 - lon1) * METRES_PER_DEG_LAT * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dx, dy);
}
