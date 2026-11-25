import unlinked from "../../data/mapbox_unlinked.json";
import raw from "../../data/places.json";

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

export type View = {
  key: ViewKey;
  label: string;
  /** Marker colour. White glyphs on it must stay legible. */
  color: string;
  glyph: GlyphKey;
};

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
  /** IDs of records merged into this one. Old links and marks may use them. */
  aka?: string[];
  /** Building numbers of wings that belong to this building. */
  parts?: string[];
  /** Mapbox Standard POI feature ID(s), if Mapbox shows this place too. */
  mb?: number | number[];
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
  {
    key: "food",
    label: "Cafeterias",
    one: "Cafeteria",
    color: "#d4402c",
    glyph: "restaurant",
    cats: ["cafeteria"],
  },
  {
    key: "eat",
    label: "Restaurants",
    one: "Restaurant",
    color: "#e07800",
    glyph: "noodle",
    cats: ["restaurant"],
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
    key: "cvs",
    label: "Convenience stores",
    one: "Convenience store",
    color: "#0d8a7e",
    glyph: "convenience",
    cats: ["convenience_store"],
  },
  {
    key: "shop",
    label: "Shops",
    one: "Shop",
    color: "#1c7fc4",
    glyph: "shop",
    cats: ["bookstore", "stationery", "gift_shop", "optician", "florist", "art_supply", "retail"],
  },
  {
    key: "service",
    label: "Services",
    one: "Service",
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
    label: "Sports",
    one: "Sports facility",
    color: "#2b8f47",
    glyph: "fitness",
    cats: ["sports"],
  },
];

export const GROUP_BY_KEY = Object.fromEntries(GROUPS.map((g) => [g.key, g])) as Record<
  GroupKey,
  Group
>;

export const EXPLORE_VIEW: View = {
  key: "all",
  label: "Explore",
  color: "#475569",
  glyph: "compass",
};

export const VIEWS: View[] = [EXPLORE_VIEW, ...GROUPS];

export const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((v) => [v.key, v])) as Record<
  ViewKey,
  View
>;

// Iconic campus landmarks shown by name at overview zoom in Explore, mapped to Mapbox Standard Maki icons.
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

const CATEGORY_LABEL: Record<string, string> = {
  cafe: "Café",
  cafeteria: "Cafeteria",
  restaurant: "Restaurant",
  study_space: "Study space",
  library: "Library",
  lounge: "Lounge",
  computer_room: "Computer room",
  convenience_store: "Convenience store",
  bookstore: "Bookstore",
  stationery: "Stationery",
  gift_shop: "Gift shop",
  optician: "Optical shop",
  florist: "Florist",
  art_supply: "Art supply",
  retail: "Shop",
  bank: "Bank",
  post_office: "Post office",
  pharmacy: "Pharmacy",
  health: "Health center",
  hospital: "Hospital",
  copy_shop: "Copy shop",
  service: "Campus service",
  support_center: "Support center",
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

const spotGroup = (category?: string): GroupKey => groupOfCategory[category ?? ""] ?? "shop";

const spotGlyph = (group: GroupKey): GlyphKey => GROUP_BY_KEY[group].glyph;

/** What kind of place this is, in a few words. */
export const kindLabel = (p: Place): string =>
  p.kind === "building"
    ? (p.t && BUILDING_TYPE[p.t]) || "Building"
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
const ALIASES = new Map(PLACES.flatMap((p) => (p.aka ?? []).map((old) => [old, p.id] as const)));
/** The current ID of a place, also for the ID of a record merged into it. */
export const placeId = (id: string) => (PLACE_BY_ID.has(id) ? id : ALIASES.get(id));
/** The Mapbox Standard POI feature IDs linked to a place. */
export const mapboxIds = (place: Pick<Place, "mb">): readonly number[] =>
  place.mb === undefined || place.mb === null
    ? []
    : Array.isArray(place.mb)
      ? place.mb
      : [place.mb];

export const PLACE_BY_MAPBOX_ID = new Map(
  PLACES.flatMap((p) => mapboxIds(p).map((id) => [id, p] as const)),
);
const UNLINKED_MAPBOX_IDS = new Set(unlinked.map((u) => u.id));
/** Mapbox points that are wrong, such as a shop that moved. The map hides them. */
export const HIDDEN_MAPBOX_IDS = unlinked.flatMap((u) => ("hide" in u && u.hide ? [u.id] : []));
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

/** Mapbox Standard Maki icon for a building in Explore. */
export const buildingMaki = (place: Place): string =>
  (place.n && LANDMARK_MAKI[place.n]) || "college";

/** Mapbox Standard Maki icon for a spot, using specific icons for services where Standard has them. */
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

// Conservative runtime fallback for Mapbox POIs whose feature ID rotated since the last snapshot.
const IGNORED_POI_CLASSES = new Set([
  "park_like",
  "motorist",
  "visitor_amenities",
  "public_facilities",
  "religion",
  "historic",
  "landmark",
]);
const IGNORED_POI_MAKIS = new Set([
  "park",
  "garden",
  "bank",
  "post",
  "toilet",
  "parking",
  "bicycle",
  "monument",
  "information",
  "drinking-water",
  "religious-buddhist",
  "tennis",
  "basketball",
  "pitch",
  "theatre",
  "watermill",
]);
const IGNORED_POI_NAMES = new Set([
  "교수아파트",
  "facultyapartments",
  "관악캠퍼스",
  "gwanakcampus",
  "관악사",
  "gwanaksagraduatehouse",
  "gwanaksaundergraduatehouse",
  "gwanaksafamilyhouse",
]);
const GENERIC_POI_NAMES = new Set([
  "자연과학대학",
  "공과대학",
  "인문대학",
  "약학대학",
  "미술대학",
  "사범대학",
  "법과대학",
  "음악대학",
  "collegeofnaturalsciences",
  "collegeofengineering",
  "collegeofhumanities",
  "collegeofpharmacy",
  "collegeoffinearts",
  "collegeofeducation",
  "collegeoflaw",
  "collegeofmusic",
  "observatory",
]);

const BUILDING_POI_MAKIS = new Set([
  "marker",
  "college",
  "museum",
  "art-gallery",
  "dentist",
  "veterinary",
  "car-repair",
]);
const BUILDING_POI_CLASSES = new Set(["education", "building", "place_like", "general"]);

function normalizePoiName(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/\(.*?\)|\[[a-z]{2,8}\]/gi, "")
    .replace(/^(?:seoul national university|snu|서울대학교|서울대)\s*/i, "")
    .replaceAll(/[^a-z0-9가-힣]/g, "");
}

const PLACE_NAME_KEYS = new Map(
  PLACES.map((p) => [
    p.id,
    [p.ko, p.en]
      .filter((s): s is string => Boolean(s))
      .map(normalizePoiName)
      .filter(Boolean),
  ]),
);

function poiNameMatches(featureKey: string, placeKey: string): boolean {
  if (featureKey === placeKey) return true;
  const shorter = Math.min(featureKey.length, placeKey.length);
  const hasHangul = /[가-힣]/.test(featureKey) && /[가-힣]/.test(placeKey);
  return (
    shorter >= (hasHangul ? 3 : 5) &&
    (featureKey.includes(placeKey) || placeKey.includes(featureKey))
  );
}

export type MapboxPoiCandidate = {
  id?: number;
  names: readonly string[];
  lat: number;
  lon: number;
  class?: string;
  maki?: string;
};

/** Resolve a Mapbox Standard POI to one of our places: precomputed ID first, then a strict fallback. */
export function matchMapboxPoi(poi: MapboxPoiCandidate): Place | undefined {
  if (poi.id !== undefined) {
    const exact = PLACE_BY_MAPBOX_ID.get(poi.id);
    if (exact) return exact;
    if (UNLINKED_MAPBOX_IDS.has(poi.id)) return undefined;
  }
  if (
    (poi.maki && IGNORED_POI_MAKIS.has(poi.maki)) ||
    (poi.class && IGNORED_POI_CLASSES.has(poi.class) && poi.maki !== "library")
  ) {
    return undefined;
  }
  const names = poi.names.map((s) => s.trim()).filter(Boolean);
  if (!names.length) return undefined;

  const buildingLike =
    (!poi.maki || BUILDING_POI_MAKIS.has(poi.maki)) &&
    (!poi.class || BUILDING_POI_CLASSES.has(poi.class));

  if (buildingLike) {
    for (const name of names) {
      const num = /^(?:관악\s*)?(\d+(?:-\d+)?[A-Z]?)(?:동|\b)/.exec(name)?.[1];
      const building = num ? BUILDING_BY_NUMBER.get(num) : undefined;
      if (building && distanceMetres(poi.lat, poi.lon, building.lat, building.lon) <= 60) {
        return building;
      }
    }
  }

  const keys = [...new Set(names.map(normalizePoiName).filter(Boolean))];
  if (!keys.length || keys.every((k) => IGNORED_POI_NAMES.has(k))) return undefined;
  const allGeneric = keys.every((k) => GENERIC_POI_NAMES.has(k));
  const maxDist = allGeneric ? 15 : 45;

  const hits: { place: Place; dist: number; preferred: boolean }[] = [];
  for (const place of PLACES) {
    if (allGeneric && place.kind !== "building") continue;
    const dist = distanceMetres(poi.lat, poi.lon, place.lat, place.lon);
    if (dist > (allGeneric ? 30 : 60)) continue;
    const placeKeys = PLACE_NAME_KEYS.get(place.id) ?? [];
    if (keys.some((k) => placeKeys.some((pk) => poiNameMatches(k, pk)))) {
      hits.push({
        place,
        dist,
        preferred: buildingLike ? place.kind === "building" : place.kind === "spot",
      });
    }
  }
  if (!hits.length) return undefined;
  hits.sort((a, b) => a.dist - b.dist || Number(b.preferred) - Number(a.preferred));
  const best = hits[0];
  if (best.dist > maxDist) return undefined;
  if (hits.slice(1).some((h) => h.dist - best.dist < 15 && !(best.preferred && !h.preferred))) {
    return undefined;
  }
  // Avoid snapping a rotated building label onto a neighbouring building when the POI sits
  // directly on another building's footprint (e.g. a shared research center name on an annex).
  if (best.place.kind === "building" && best.dist > 12) {
    for (const place of PLACES) {
      if (place.kind !== "building" || place.id === best.place.id) continue;
      if (distanceMetres(poi.lat, poi.lon, place.lat, place.lon) < best.dist - 8) {
        return undefined;
      }
    }
  }
  return best.place;
}
