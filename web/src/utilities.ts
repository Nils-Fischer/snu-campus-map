import raw from "../../data/utilities.json";
import type { GlyphKey } from "./icons";

export type UtilityKind =
  | "atm"
  | "restroom"
  | "aed"
  | "parking"
  | "bicycle"
  | "mobility"
  | "smoking";

export type Utility = {
  id: string;
  kind: UtilityKind;
  n?: string;
  ko: string;
  en: string;
  f?: string;
  lat: number;
  lon: number;
  mapLat: number;
  mapLon: number;
  wd?: string;
  sa?: string;
  su?: string;
};

export type UtilityLayer = {
  kind: UtilityKind;
  label: string;
  one: string;
  color: string;
  glyph: GlyphKey;
  count: number;
  keywords: readonly string[];
};

const LAYER_DEFS: readonly Omit<UtilityLayer, "count">[] = [
  {
    kind: "atm",
    label: "ATMs",
    one: "ATM",
    color: "#0f766e",
    glyph: "atm",
    keywords: ["atm", "cash", "현금", "인출", "은행"],
  },
  {
    kind: "restroom",
    label: "Accessible restrooms",
    one: "Accessible restroom",
    color: "#2563eb",
    glyph: "restroom",
    keywords: [
      "restroom",
      "toilet",
      "bathroom",
      "wc",
      "wheelchair",
      "barrier",
      "accessible",
      "disabled",
      "화장실",
      "장애인",
      "배리어프리",
    ],
  },
  {
    kind: "aed",
    label: "AEDs",
    one: "AED",
    color: "#dc2626",
    glyph: "aed",
    keywords: ["aed", "defibrillator", "심장", "충격기", "제세동기", "응급"],
  },
  {
    kind: "parking",
    label: "Parking",
    one: "Parking lot",
    color: "#4f46e5",
    glyph: "parking",
    keywords: ["parking", "car", "garage", "주차", "주차장"],
  },
  {
    kind: "bicycle",
    label: "Bicycle racks",
    one: "Bicycle rack",
    color: "#16a34a",
    glyph: "bicycle",
    keywords: ["bike", "bicycle", "cycling", "rack", "자전거", "거치대"],
  },
  {
    kind: "mobility",
    label: "E-scooter parking",
    one: "E-scooter parking",
    color: "#d97706",
    glyph: "mobility",
    keywords: ["scooter", "kickboard", "mobility", "pm", "킥보드", "전동", "개인형"],
  },
  {
    kind: "smoking",
    label: "Smoking areas",
    one: "Smoking area",
    color: "#64748b",
    glyph: "smoking",
    keywords: ["smoking", "smoke", "cigarette", "흡연", "담배", "꽁초"],
  },
];

type RawUtility = Omit<Utility, "mapLat" | "mapLon">;

export const UTILITIES: Utility[] = (raw as RawUtility[]).map((u) => ({
  ...u,
  mapLat: u.lat,
  mapLon: u.lon,
}));

// Spread utilities of the same kind that share one building point on a small ring.
const METRES_PER_DEG_LAT = 111_320;
const stacks = new Map<string, Utility[]>();
for (const u of UTILITIES) {
  const key = `${u.kind}:${u.lat},${u.lon}`;
  stacks.set(key, [...(stacks.get(key) ?? []), u]);
}
for (const list of stacks.values()) {
  if (list.length <= 1) continue;
  const radius = 7 + Math.min(list.length, 10) * 1.1;
  list.forEach((u, i) => {
    const angle = -Math.PI / 2 + (i / list.length) * Math.PI * 2;
    u.mapLat = u.lat - (Math.sin(angle) * radius) / METRES_PER_DEG_LAT;
    u.mapLon =
      u.lon + (Math.cos(angle) * radius) / (METRES_PER_DEG_LAT * Math.cos((u.lat * Math.PI) / 180));
  });
}

export const UTILITY_BY_ID = new Map(UTILITIES.map((u) => [u.id, u]));

const counts = new Map<UtilityKind, number>();
for (const u of UTILITIES) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);

export const UTILITY_LAYERS: readonly UtilityLayer[] = LAYER_DEFS.map((layer) => ({
  ...layer,
  count: counts.get(layer.kind) ?? 0,
}));

export const UTILITY_LAYER_BY_KIND = Object.fromEntries(
  UTILITY_LAYERS.map((l) => [l.kind, l]),
) as Record<UtilityKind, UtilityLayer>;

const BY_BUILDING = new Map<string, Utility[]>();
for (const u of UTILITIES) {
  if (!u.n) continue;
  const list = BY_BUILDING.get(u.n);
  if (list) list.push(u);
  else BY_BUILDING.set(u.n, [u]);
}

export type BuildingFacility = {
  kind: UtilityKind;
  layer: UtilityLayer;
  count: number;
  summary: string;
};

function formatFloors(rawFloors: readonly (string | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawFloors) {
    if (!item) continue;
    for (const part of item.split(",")) {
      const clean = part.trim();
      if (!clean) continue;
      const label = /^B/i.test(clean) ? clean.toUpperCase() : `${clean}F`;
      if (!seen.has(label)) {
        seen.add(label);
        out.push(label);
      }
    }
  }
  return out.join(", ");
}

/** Compact per-layer summary of utilities located in or immediately outside a building. */
export function utilitiesInBuilding(
  number: string | undefined,
  parts?: readonly string[],
): BuildingFacility[] {
  if (!number) return [];
  const numbers = [number, ...(parts ?? [])];
  const found: Utility[] = [];
  const seen = new Set<string>();
  for (const n of numbers) {
    for (const u of BY_BUILDING.get(n) ?? []) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      found.push(u);
    }
  }
  if (!found.length) return [];

  const grouped = new Map<UtilityKind, Utility[]>();
  for (const u of found) {
    const list = grouped.get(u.kind);
    if (list) list.push(u);
    else grouped.set(u.kind, [u]);
  }

  const result: BuildingFacility[] = [];
  for (const layer of UTILITY_LAYERS) {
    const items = grouped.get(layer.kind);
    if (!items?.length) continue;
    const floors = formatFloors(items.map((u) => u.f));
    let summary: string;
    if (layer.kind === "atm") {
      const banks = [
        ...new Set(items.map((u) => u.en.replace(/\s*ATM.*$/i, "").trim()).filter(Boolean)),
      ];
      const bankText = banks.length ? banks.join(", ") : `${items.length} ATM`;
      summary = floors ? `${bankText} · ${floors}` : bankText;
    } else if (layer.kind === "restroom") {
      summary = floors || "Available";
    } else if (layer.kind === "aed") {
      const countText = items.length > 1 ? `${items.length} units` : "1 unit";
      summary = floors ? `${countText} · ${floors}` : countText;
    } else {
      summary = floors || (items.length > 1 ? `${items.length} spots` : "Nearby");
    }
    result.push({ kind: layer.kind, layer, count: items.length, summary });
  }
  return result;
}

/** Match utility overlays when a user searches for infrastructure keywords (e.g. "atm", "aed", "bike"). */
export function matchingUtilityLayers(rawQuery: string): UtilityLayer[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  return UTILITY_LAYERS.filter((layer) =>
    tokens.some((tok) =>
      layer.keywords.some((kw) => kw.startsWith(tok) || (tok.length >= 3 && tok.includes(kw))),
    ),
  );
}
