import {
  GeolocateControl,
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
} from "maplibre-gl";
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONFeatureDiff,
  GeoJSONSource,
  MapGeoJSONFeature,
  MapMouseEvent,
  MapOptions,
  PointLike,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, Point } from "geojson";
import {
  CAMPUS_BOUNDS,
  GROUP_BY_KEY,
  GROUPS,
  PLACE_BY_ID,
  PLACES,
  buildingByNumber,
  buildingMaki,
  isLandmark,
  isUtilityBuilding,
  spotMaki,
} from "./data";
import type { GroupKey, Place, ViewKey } from "./data";
import { createCallout } from "./callout";
import { exploreRank, whereLabel } from "./checklist";
import type { OpenCode } from "./checklist";
import { openStatus } from "./hours";
import { MESSAGES } from "./i18n";
import type { Lang } from "./i18n";
import { CHECK_PATH, GLYPHS, MAKI_PATHS, TRANSIT_PATHS } from "./icons";
import type { GlyphKey } from "./icons";
import {
  TRANSIT_ICONS,
  applyBasemapLanguage,
  applyBasemapTheme,
  basemapStyle,
  setBasemap3d,
  setBasemapTransit,
} from "./basemap";
import { TILE_BOUNDS } from "./tiles";
import type { MarkStore } from "./store";
import {
  UTILITIES,
  UTILITY_BY_ID,
  UTILITY_LAYERS,
  UTILITY_LAYER_BY_KIND,
  layerLabel,
  utilityNames,
} from "./utilities";
import type { Utility, UtilityKind } from "./utilities";

// MapLibre derives its worker URL from import.meta.url, which breaks once Vite pre-bundles or hashes the module.
setWorkerUrl(workerUrl);

// public/fonts has Noto Sans Regular/Bold/Italic; Korean glyphs render locally via Pretendard/system fonts.
const FONT_MEDIUM = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];
const LOCAL_CJK_FONT =
  '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

function hexChannel(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, "0");
}

/** Darker shade of a hex colour, for map label text on the light basemap. */
function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number) => hexChannel(v * (1 - amount));
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Lighter tint of a hex colour, for markers and labels on the night basemap. */
function tint(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number) => hexChannel(v + (255 - v) * amount);
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

// Each place group keeps its own signature colour in single-category views.
// In the combined Explore overview, pins use luminous Apple Maps-inspired semantic colours
// with soft color-tinted labels, reserving bold dark text for the selected place.
type ExploreFamily = "dining" | "campus" | "shop" | "service" | "health" | "sport";
const EXPLORE_FAMILIES: readonly ExploreFamily[] = [
  "dining",
  "campus",
  "shop",
  "service",
  "health",
  "sport",
];
const EXPLORE_PALETTE: Record<
  ExploreFamily,
  { icon: string; iconNight: string; text: string; textNight: string }
> = {
  dining: { icon: "#ff9500", iconNight: "#ffb340", text: "#c26700", textNight: "#ffc266" },
  campus: { icon: "#9e7858", iconNight: "#c7a78b", text: "#78583e", textNight: "#d6bda6" },
  shop: { icon: "#3ba3b8", iconNight: "#74c8d8", text: "#24788a", textNight: "#8fd6e3" },
  service: { icon: "#7e90a8", iconNight: "#a8b7cc", text: "#5a6b82", textNight: "#bcc8da" },
  health: { icon: "#f25c69", iconNight: "#ff8791", text: "#c43b47", textNight: "#ff9ea6" },
  sport: { icon: "#4db857", iconNight: "#7dd686", text: "#32853a", textNight: "#99e0a0" },
};

function exploreFamily(p: Pick<Place, "group" | "c">): ExploreFamily {
  if (p.group === "cafe" || p.group === "food" || p.group === "eat") return "dining";
  if (p.group === "b" || p.group === "study") return "campus";
  if (p.group === "cvs" || p.group === "shop") return "shop";
  if (p.group === "sport") return "sport";
  if (p.c === "hospital" || p.c === "pharmacy" || p.c === "health") return "health";
  return "service";
}

const byFamily = (pick: (fam: ExploreFamily) => string): ExpressionSpecification =>
  [
    "match",
    ["get", "fam"],
    EXPLORE_FAMILIES[0],
    pick(EXPLORE_FAMILIES[0]),
    ...EXPLORE_FAMILIES.slice(1).flatMap((fam) => [fam, pick(fam)]),
    "#7e90a8",
  ] as ExpressionSpecification;

const groupColor = (key: GroupKey, night: boolean) => {
  const base = GROUP_BY_KEY[key].color;
  return night ? tint(base, 0.38) : base;
};
const exploreColor = (p: Pick<Place, "group" | "c">, night: boolean) => {
  const c = EXPLORE_PALETTE[exploreFamily(p)];
  return night ? c.iconNight : c.icon;
};
const groupText = (key: GroupKey, night: boolean) => {
  const base = GROUP_BY_KEY[key].color;
  return night ? tint(base, 0.5) : shade(base, 0.18);
};

/** Canvas-rendered circular POI icon IDs for single-category views. */
function spotIcon(night: boolean): ExpressionSpecification {
  const theme = night ? "1" : "0";
  return [
    "concat",
    "gp-s:",
    ["get", "group"],
    ":",
    ["get", "maki"],
    ":",
    ["case", ["==", ["get", "v"], 1], "1", "0"],
    ":",
    theme,
  ] as ExpressionSpecification;
}

/** Canvas-rendered circular POI icon IDs for Explore (favourites in gold). */
function exploreIcon(night: boolean): ExpressionSpecification {
  const theme = night ? "1" : "0";
  return [
    "concat",
    "gp-e:",
    ["get", "fam"],
    ":",
    ["get", "maki"],
    ":",
    ["case", ["==", ["get", "fav"], 1], "1", "0"],
    ":",
    ["case", ["==", ["get", "v"], 1], "1", "0"],
    ":",
    theme,
  ] as ExpressionSpecification;
}

/** Label colours for the day (light mode) and night (dark mode) basemap. */
function palette(night: boolean) {
  return {
    label: byGroup((key) => groupText(key, night)),
    exploreLabel: byFamily((fam) =>
      night ? EXPLORE_PALETTE[fam].textNight : EXPLORE_PALETTE[fam].text,
    ),
    name: night ? tint(GROUP_BY_KEY.b.color, 0.55) : shade(GROUP_BY_KEY.b.color, 0.25),
    buildingSubtle: night ? "#9aa6bf" : "#5a6375",
    fav: night ? "#ffd666" : "#b37300",
    muted: night ? "#9ca3af" : "#6b7280",
    halo: night ? "rgba(16,18,24,0.92)" : "rgba(255,255,255,0.95)",
    haloStrong: night ? "#101218" : "#ffffff",
    selected: night ? "#f5f5f7" : "#1d1d1f",
  };
}

const byGroup = (pick: (key: GroupKey) => string): ExpressionSpecification =>
  [
    "match",
    ["get", "group"],
    GROUPS[0].key,
    pick(GROUPS[0].key),
    ...GROUPS.slice(1).flatMap((g) => [g.key, pick(g.key)]),
    "#555",
  ] as ExpressionSpecification;

// ---------- marker images ----------
// Spot/Explore circular pins, small dots, and building number plates, drawn at 2×.
const PR = 2;

function draw(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w * PR;
  canvas.height = h * PR;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available.");
  ctx.scale(PR, PR);
  paint(ctx);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function tick(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, width: number) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 15, size / 15);
  ctx.lineWidth = (width * 15) / size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(CHECK_PATH));
  ctx.restore();
}

function drawPath(
  ctx: CanvasRenderingContext2D,
  path: string,
  cx: number,
  cy: number,
  size: number,
) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 15, size / 15);
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- CanvasRenderingContext2D.fill(Path2D), not Array.prototype.fill
  ctx.fill(new Path2D(path));
  ctx.restore();
}

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  key: GlyphKey,
  cx: number,
  cy: number,
  size: number,
) {
  drawPath(ctx, GLYPHS[key], cx, cy, size);
}

/** Circular Maki badge matching Mapbox Standard's POI marker proportions. */
function drawPinBadge(maki: string, background: string, ink: string, stroke: string) {
  const path = MAKI_PATHS[maki] ?? MAKI_PATHS.marker;
  return draw(22, 22, (ctx) => {
    ctx.beginPath();
    ctx.arc(11, 11, 9.2, 0, Math.PI * 2);
    ctx.fillStyle = background;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = ink;
    drawPath(ctx, path, 11, 11, 11);
  });
}

function resolvePinStyle(
  id: string,
): { maki: string; bg: string; ink: string; stroke: string } | null {
  const parts = id.split(":");
  if (parts[0] === "gp-s" && parts.length === 5) {
    const group = parts[1] as GroupKey;
    const maki = parts[2];
    const visited = parts[3] === "1";
    const night = parts[4] === "1";
    if (!Object.hasOwn(GROUP_BY_KEY, group)) return null;
    if (visited) {
      const c = GROUP_BY_KEY[group].color;
      return { maki, bg: "#ffffff", ink: c, stroke: c };
    }
    const ink = night ? "#0d0d0d" : "#ffffff";
    return { maki, bg: groupColor(group, night), ink, stroke: ink };
  }
  if (parts[0] === "gp-e" && parts.length === 6) {
    const fam = parts[1] as ExploreFamily;
    const maki = parts[2];
    const fav = parts[3] === "1";
    const visited = parts[4] === "1";
    const night = parts[5] === "1";
    if (!Object.hasOwn(EXPLORE_PALETTE, fam)) return null;
    const ink = night ? "#0d0d0d" : "#ffffff";
    if (fav && visited) return { maki, bg: "#ffffff", ink: "#e09600", stroke: "#e09600" };
    if (fav) return { maki, bg: night ? "#ffc93d" : "#f5a600", ink, stroke: ink };
    if (visited) {
      const c = EXPLORE_PALETTE[fam].icon;
      return { maki, bg: "#ffffff", ink: c, stroke: c };
    }
    const bg = night ? EXPLORE_PALETTE[fam].iconNight : EXPLORE_PALETTE[fam].icon;
    return { maki, bg, ink, stroke: ink };
  }
  return null;
}

function ensurePinImage(map: MapLibreMap, id: string): boolean {
  if (map.hasImage(id)) return true;
  const spec = resolvePinStyle(id);
  if (!spec) return false;
  map.addImage(id, drawPinBadge(spec.maki, spec.bg, spec.ink, spec.stroke), { pixelRatio: PR });
  return true;
}

function prewarmPinImages(map: MapLibreMap, night: boolean) {
  const theme = night ? "1" : "0";
  const seen = new Set<string>();
  for (const p of PLACES) {
    const maki = p.kind === "building" ? buildingMaki(p) : spotMaki(p);
    const fam = exploreFamily(p);
    for (const v of ["0", "1"] as const) {
      seen.add(`gp-e:${fam}:${maki}:0:${v}:${theme}`);
      if (p.kind === "spot") seen.add(`gp-s:${p.group}:${maki}:${v}:${theme}`);
    }
  }
  for (const id of seen) ensurePinImage(map, id);
}

function addImages(map: MapLibreMap, night: boolean) {
  const add = (
    id: string,
    data: ImageData,
    options: Parameters<MapLibreMap["addImage"]>[2] = {},
  ) => {
    if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: PR, ...options });
  };
  for (const g of GROUPS) {
    const color = g.color;
    // Small dots for places outside the active group, and under every active marker.
    add(
      `gp-dot-${g.key}`,
      draw(10, 10, (ctx) => {
        ctx.beginPath();
        ctx.arc(5, 5, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
      }),
    );
    add(
      `gp-dot-${g.key}-done`,
      draw(10, 10, (ctx) => {
        ctx.beginPath();
        ctx.arc(5, 5, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(5, 5, 3, 0, Math.PI * 2);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = color;
        ctx.stroke();
      }),
    );
  }
  for (const fam of EXPLORE_FAMILIES) {
    const color = EXPLORE_PALETTE[fam].icon;
    add(
      `gp-edot-${fam}`,
      draw(10, 10, (ctx) => {
        ctx.beginPath();
        ctx.arc(5, 5, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
      }),
    );
    add(
      `gp-edot-${fam}-done`,
      draw(10, 10, (ctx) => {
        ctx.beginPath();
        ctx.arc(5, 5, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(5, 5, 3, 0, Math.PI * 2);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = color;
        ctx.stroke();
      }),
    );
  }

  // Buildings: a stretchable number plate, like a Standard road shield.
  const blue = GROUP_BY_KEY.b.color;
  const plate = (
    ctx: CanvasRenderingContext2D,
    w: number,
    fill: string,
    stroke: string,
    lw: number,
  ) => {
    ctx.beginPath();
    ctx.roundRect(lw / 2 + 0.25, lw / 2 + 0.25, w - lw - 0.5, 20 - lw - 0.5, 5);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  };
  add(
    "gp-plate",
    draw(22, 20, (ctx) => plate(ctx, 22, blue, "#fff", 1.5)),
    {
      stretchX: [[7 * PR, 15 * PR]],
      stretchY: [[8 * PR, 12 * PR]],
      content: [5 * PR, 3 * PR, 17 * PR, 17 * PR],
    },
  );
  add(
    "gp-plate-done",
    draw(32, 20, (ctx) => {
      plate(ctx, 32, "#fff", blue, 1.8);
      ctx.strokeStyle = blue;
      tick(ctx, 9.5, 10.2, 11, 2);
    }),
    {
      stretchX: [[19 * PR, 25 * PR]],
      stretchY: [[8 * PR, 12 * PR]],
      content: [15.5 * PR, 3 * PR, 27 * PR, 17 * PR],
    },
  );

  // Basemap transit stops: a small blue badge, in place of a sprite.
  const transit = (path: string) =>
    draw(16, 16, (ctx) => {
      ctx.beginPath();
      ctx.roundRect(1, 1, 14, 14, 4);
      ctx.fillStyle = "#3f78b5";
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.save();
      ctx.translate(3, 3);
      ctx.scale(10 / 15, 10 / 15);
      ctx.fillStyle = "#fff";
      // Windows and lamps are holes in the vehicle, so the fill is even-odd.
      // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- CanvasRenderingContext2D.fill(Path2D), not Array.prototype.fill
      ctx.fill(new Path2D(path), "evenodd");
      ctx.restore();
    });
  add(TRANSIT_ICONS.bus, transit(TRANSIT_PATHS.bus));
  add(TRANSIT_ICONS.rail, transit(TRANSIT_PATHS.rail));

  prewarmPinImages(map, night);
}

function addUtilityImages(map: MapLibreMap) {
  // Utility overlays: compact rounded-square badges distinct from circular place markers.
  for (const layer of UTILITY_LAYERS) {
    const id = `gp-util-${layer.kind}`;
    if (map.hasImage(id)) continue;
    map.addImage(
      id,
      draw(22, 22, (ctx) => {
        ctx.beginPath();
        ctx.roundRect(1.5, 1.5, 19, 19, 6);
        ctx.fillStyle = layer.color;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
        ctx.fillStyle = "#fff";
        drawGlyph(ctx, layer.glyph, 11, 11, 11.5);
      }),
      { pixelRatio: PR },
    );
  }
}

// ---------- map ----------
export type CampusMap = {
  update(
    group: ViewKey,
    shownIds: ReadonlySet<string>,
    selected: string | null,
    options?: {
      filtered?: boolean;
      openState?: ReadonlyMap<string, OpenCode>;
      changedIds?: readonly string[];
    },
  ): void;
  setUtilities(activeKinds: ReadonlySet<UtilityKind>): void;
  /** Show the place labels, the basemap and the popups in this language. */
  setLanguage(lang: Lang): void;
  /** Centre a place in the part of the map that `padding` leaves uncovered. */
  flyTo(id: string, padding?: Padding): void;
  /** Pan a short way so the place is in view. Do nothing if it is in view already. */
  reveal(id: string, padding: Padding): void;
  /** Give the map keyboard focus, so the arrow keys pan it. */
  focus(): void;
  onPick(fn: (id: string) => void): void;
  onLocate(fn: (lat: number, lon: number) => void): void;
  onLocateError(fn: () => void): void;
  locateMe(): boolean;
  destroy(): void;
};

type Padding = { top: number; right: number; bottom: number; left: number };

const dark = matchMedia("(prefers-color-scheme: dark)");

const INTERACTIVE = [
  "gp-plates",
  "gp-explore-pois",
  "gp-spots",
  "gp-names",
  "gp-explore-buildings",
  "gp-dots",
];

/** Each place label's text, with the name in the language. Features carry both names. */
function textFields(lang: Lang): Record<string, ExpressionSpecification> {
  const name: ExpressionSpecification = ["get", lang === "ko" ? "name_ko" : "name_en"];
  const isBuilding: ExpressionSpecification = ["==", ["get", "kind"], "building"];
  const explore: ExpressionSpecification = ["==", ["get", "e"], 1];
  const withNumber: ExpressionSpecification = ["concat", name, " · ", ["get", "n"]];
  const numbered: ExpressionSpecification = ["all", isBuilding, ["!=", ["get", "n"], ""]];
  return {
    "gp-explore-buildings": ["step", ["zoom"], name, 17, withNumber],
    "gp-names": name,
    "gp-spots": name,
    "gp-explore-pois": ["step", ["zoom"], name, 17, ["case", numbered, withNumber, name]],
    "gp-selected": [
      "step",
      ["zoom"],
      ["case", ["all", ["!", explore], isBuilding], ["concat", ["get", "n"], "  ", name], name],
      17,
      ["case", numbered, ["case", explore, withNumber, ["concat", ["get", "n"], "  ", name]], name],
    ],
  };
}

export function createMap(
  container: HTMLElement,
  store: MarkStore,
  inset: Padding,
  onLoadError: (failed: boolean) => void,
  initialLang: Lang = "en",
  /** Direct place URL landing target; initializes the camera directly instead of fitting campus bounds first. */
  initialPlaceId?: string | null,
): CampusMap {
  let lang = initialLang;
  const initialPlace = initialPlaceId ? PLACE_BY_ID.get(initialPlaceId) : undefined;
  const initialCamera: Partial<
    Pick<MapOptions, "center" | "zoom" | "bounds" | "fitBoundsOptions">
  > = initialPlace
    ? {
        center: [initialPlace.mapLon, initialPlace.mapLat],
        zoom: 17,
      }
    : {
        bounds: CAMPUS_BOUNDS,
        fitBoundsOptions: {
          padding: {
            top: 24 + inset.top,
            right: 24 + inset.right,
            bottom: 24 + inset.bottom,
            left: 24 + inset.left,
          },
        },
      };

  const style = basemapStyle({
    night: dark.matches,
    lang,
    showTransit: true,
    show3d: false,
  });

  const map = new MapLibreMap({
    container,
    style,
    localIdeographFontFamily: LOCAL_CJK_FONT,
    attributionControl: { compact: true },
    ...initialCamera,
    // The self-hosted tiles cover only this area.
    maxBounds: TILE_BOUNDS,
    pitch: 30,
    hash: false,
  });
  if (initialPlace) map.setPadding(inset);
  map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
  const geolocate = new GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: true,
  });
  map.addControl(geolocate, "top-right");
  let destroyed = false;
  let scaleMounted = false;
  function mountScale() {
    if (scaleMounted || destroyed) return;
    scaleMounted = true;
    map.addControl(new ScaleControl({ unit: "metric" }), "bottom-right");
  }
  let idleCallbackId: number | undefined;
  let idleTimeoutId: ReturnType<typeof setTimeout> | undefined;
  map.on("error", () => {
    if (!map.getSource("places")) onLoadError(true);
  });
  map.on("styleimagemissing", (e) => {
    ensurePinImage(map, e.id);
  });

  let pick: (id: string) => void = () => {};
  let locate: (lat: number, lon: number) => void = () => {};
  let locateError: () => void = () => {};
  geolocate.on("geolocate", (e) => locate(e.coords.latitude, e.coords.longitude));
  geolocate.on("error", () => locateError());

  let group: ViewKey = "all";
  let shown: ReadonlySet<string> = new Set();
  let selected: string | null = null;
  let filtered = false;
  let openState: ReadonlyMap<string, OpenCode> = new Map();
  let activeUtilities: ReadonlySet<UtilityKind> = new Set();
  let utilityPopup: Popup | null = null;

  function utilityFeatures(): FeatureCollection<Point> {
    if (!activeUtilities.size) return { type: "FeatureCollection", features: [] };
    return {
      type: "FeatureCollection",
      features: UTILITIES.filter((u) => activeUtilities.has(u.kind)).map((u) => ({
        type: "Feature",
        id: u.id,
        geometry: { type: "Point", coordinates: [u.mapLon, u.mapLat] },
        properties: { id: u.id, kind: u.kind, label_en: u.en, label_ko: u.ko },
      })),
    };
  }

  function closeUtilityPopup() {
    utilityPopup?.remove();
    utilityPopup = null;
  }

  let popupUtility: Utility | null = null;

  function openUtilityPopup(u: Utility) {
    closeUtilityPopup();
    popupUtility = u;
    const t = MESSAGES[lang];
    const names = utilityNames(u, lang);
    const layer = UTILITY_LAYER_BY_KIND[u.kind];
    const root = document.createElement("div");
    root.className = "gp-upop";
    root.style.setProperty("--lc", layer.color);

    const head = document.createElement("div");
    head.className = "gp-upop-head";
    const tag = document.createElement("span");
    tag.className = "gp-upop-tag";
    tag.textContent = layerLabel(u.kind, lang).one;
    head.append(tag);
    if (u.wd || u.sa || u.su) {
      const status = openStatus(u, new Date(), lang);
      if (status) {
        const st = document.createElement("span");
        st.className = "ost";
        st.dataset.tone = status.tone;
        st.textContent = status.short;
        head.append(st);
      }
    }
    root.append(head);

    const title = document.createElement("p");
    title.className = "gp-upop-title";
    title.textContent = names.name;
    root.append(title);

    if (names.alt) {
      const alt = document.createElement("p");
      alt.className = "gp-upop-ko";
      alt.lang = lang === "ko" ? "en" : "ko";
      alt.textContent = names.alt;
      root.append(alt);
    }

    const where = whereLabel(u, lang);
    if (where) {
      const meta = document.createElement("p");
      meta.className = "gp-upop-meta";
      meta.textContent = where;
      root.append(meta);
    }

    if (u.wd) {
      const hours = document.createElement("p");
      hours.className = "gp-upop-meta";
      hours.textContent = u.wd === u.sa && u.wd === u.su ? t.daily(u.wd) : t.weekdayHours(u.wd);
      root.append(hours);
    }

    const building = buildingByNumber(u.n);
    if (building) {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "gp-upop-btn";
      action.textContent = t.openBuilding(building.n ?? "");
      action.addEventListener("click", () => {
        closeUtilityPopup();
        pick(building.id);
      });
      root.append(action);
    }

    utilityPopup = new Popup({
      closeButton: true,
      closeOnClick: true,
      maxWidth: "260px",
      offset: 14,
      className: "gp-util-popup",
    })
      .setLngLat([u.mapLon, u.mapLat])
      .setDOMContent(root)
      .addTo(map);
    utilityPopup.on("close", () => {
      if (popupUtility === u) popupUtility = null;
    });
  }

  function featureProperties(p: Place): Record<string, string | number> {
    const mark = store.get(p.id);
    const fav = mark.s ? 1 : 0;
    const open = openState.get(p.id) ?? 0;
    const landmark = isLandmark(p) ? 1 : 0;
    const explore = group === "all" ? 1 : 0;
    const pin = p.kind === "spot" || landmark || fav || filtered ? 1 : 0;
    return {
      id: p.id,
      kind: p.kind,
      group: p.group,
      fam: exploreFamily(p),
      glyph: p.glyph,
      maki: p.kind === "building" ? buildingMaki(p) : spotMaki(p),
      n: p.n ?? "",
      name_en: p.en || p.ko || p.id,
      name_ko: p.ko || p.en || p.id,
      util: isUtilityBuilding(p) ? 1 : 0,
      v: mark.v ? 1 : 0,
      fav,
      open,
      pin,
      rank: exploreRank(p, mark, open),
      e: explore,
      f: filtered ? 1 : 0,
      a: explore || p.group === group ? 1 : 0,
      s: shown.has(p.id) ? 1 : 0,
      sel: p.id === selected ? 1 : 0,
    };
  }

  function feature(p: Place): Feature<Point> {
    return {
      type: "Feature",
      id: p.id,
      geometry: { type: "Point", coordinates: [p.mapLon, p.mapLat] },
      properties: featureProperties(p),
    };
  }

  const callout = createCallout(map);
  const selectedPlace = () => (selected ? PLACE_BY_ID.get(selected) : undefined);
  // Match the place's map icon colour (family colour or gold for favourites in Explore;
  // signature group colour in single-category views).
  const calloutColors = (place: Place) => ({
    color:
      group === "all"
        ? store.get(place.id).s
          ? dark.matches
            ? "#ffc93d"
            : "#f5a600"
          : exploreColor(place, dark.matches)
        : groupColor(place.group, dark.matches),
    ink: dark.matches ? "#0d0d0d" : "#ffffff",
  });

  function showSelected() {
    const place = selectedPlace();
    if (!place) return callout.hide();
    callout.show({
      lngLat: [place.mapLon, place.mapLat],
      ...calloutColors(place),
      ...(place.kind === "building" && group !== "all"
        ? { number: place.n }
        : { glyph: place.glyph }),
    });
  }

  map.on("style.load", () => {
    onLoadError(false);
    setBasemapTransit(map, group === "all" && !filtered);

    const fields = textFields(lang);
    addImages(map, dark.matches);
    const data: FeatureCollection<Point> = {
      type: "FeatureCollection",
      features: PLACES.map(feature),
    };
    map.addSource("places", { type: "geojson", data, promoteId: "id" });

    const active: ExpressionSpecification = ["==", ["get", "a"], 1];
    const explore: ExpressionSpecification = ["==", ["get", "e"], 1];
    const filteredExp: ExpressionSpecification = ["==", ["get", "f"], 1];
    const shownExp: ExpressionSpecification = ["==", ["get", "s"], 1];
    const visited: ExpressionSpecification = ["==", ["get", "v"], 1];
    const favExp: ExpressionSpecification = ["==", ["get", "fav"], 1];
    const pinExp: ExpressionSpecification = ["==", ["get", "pin"], 1];
    const notSelected: ExpressionSpecification = ["==", ["get", "sel"], 0];
    const isBuilding: ExpressionSpecification = ["==", ["get", "kind"], "building"];
    const colors = palette(dark.matches);
    const labelColor = colors.label;
    const halo = {
      "text-halo-color": colors.halo,
      "text-halo-width": 1.3,
      "text-halo-blur": 0.2,
    } as const;

    // 1. Dots: fallback under active markers, and subtle close-up dots for other spots (unfiltered).
    map.addLayer({
      id: "gp-dots",
      type: "symbol",
      source: "places",
      filter: [
        "all",
        [
          "any",
          ["all", ["!", explore], ["!", active], ["!", isBuilding], ["!", filteredExp]],
          ["all", ["!", explore], active, shownExp],
          ["all", explore, shownExp, pinExp],
        ],
        notSelected,
      ] as FilterSpecification,
      layout: {
        "icon-image": [
          "case",
          explore,
          ["concat", "gp-edot-", ["get", "fam"], ["case", visited, "-done", ""]],
          ["concat", "gp-dot-", ["get", "group"], ["case", visited, "-done", ""]],
        ],
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14,
          ["case", ["all", ["!", explore], ["!", active]], 0.6, 0.75],
          17,
          ["case", ["all", ["!", explore], ["!", active]], 0.8, 1],
          19,
          ["case", ["all", ["!", explore], ["!", active]], 1, 1.25],
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "symbol-sort-key": ["get", "a"],
      },
      paint: {
        "icon-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          16.4,
          ["case", ["all", ["!", explore], active], 1, 0],
          17.2,
          [
            "case",
            ["all", ["!", explore], active],
            1,
            ["all", ["!", explore], ["!", active]],
            0.6,
            0.75,
          ],
        ],
      },
    });

    // 2. Context buildings: subtle architectural labels that fade in only when zoomed in,
    //    appending the building number at street zoom. Placed before POI layers so spots always win.
    map.addLayer({
      id: "gp-explore-buildings",
      type: "symbol",
      source: "places",
      minzoom: 16.4,
      filter: [
        "all",
        isBuilding,
        notSelected,
        [
          "any",
          ["all", explore, shownExp, ["!", pinExp]],
          ["all", ["!", explore], ["!", active], ["==", ["get", "util"], 0]],
        ],
      ] as FilterSpecification,
      layout: {
        "text-field": fields["gp-explore-buildings"],
        "text-font": FONT_MEDIUM,
        "text-size": ["interpolate", ["linear"], ["zoom"], 16.4, 10.5, 18, 12],
        "text-max-width": 9,
        "text-padding": 4,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: {
        "text-color": colors.buildingSubtle,
        "text-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          16.4,
          0,
          16.9,
          ["case", explore, 0.88, 0.72],
        ],
        ...halo,
      },
    });

    // 3. Building names under their number plates in Buildings mode, once there is room.
    map.addLayer({
      id: "gp-names",
      type: "symbol",
      source: "places",
      minzoom: 16.4,
      filter: [
        "all",
        ["!", explore],
        active,
        shownExp,
        isBuilding,
        notSelected,
      ] as FilterSpecification,
      layout: {
        "text-field": fields["gp-names"],
        "text-font": FONT_MEDIUM,
        "text-size": 11.5,
        "text-max-width": 8,
        "text-anchor": "top",
        "text-offset": [0, 1.45],
        "text-padding": 3,
        "symbol-sort-key": ["get", "v"],
      },
      paint: { "text-color": colors.name, ...halo },
    });

    // 4. Spots of a single active group: group-coloured POI marker plus label.
    map.addLayer({
      id: "gp-spots",
      type: "symbol",
      source: "places",
      filter: [
        "all",
        ["!", explore],
        active,
        shownExp,
        ["!", isBuilding],
        notSelected,
      ] as FilterSpecification,
      layout: {
        "icon-image": spotIcon(dark.matches),
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14,
          ["case", filteredExp, 1.15, 1],
          16,
          ["case", filteredExp, 1.3, 1.2],
          17.5,
          1.35,
        ],
        "icon-padding": 1,
        "icon-allow-overlap": filtered,
        "text-field": fields["gp-spots"],
        "text-font": FONT_MEDIUM,
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11.5, 16, 13],
        "text-max-width": 9,
        "text-anchor": "top",
        "text-offset": [0, 0.95],
        "text-padding": 3,
        "text-optional": true,
        // Unvisited open places win collisions first, then unvisited, then visited.
        "symbol-sort-key": [
          "+",
          ["*", ["get", "v"], 10],
          ["case", ["==", ["get", "open"], 1], 0, ["==", ["get", "open"], 0], 1, 2],
        ],
      },
      paint: {
        "text-color": ["case", visited, colors.muted, labelColor],
        ...halo,
      },
    });

    // 5. Explore POIs: ranked spots, iconic landmarks, favourites, and search matches.
    //    Favourites, open spots and landmarks win collisions; overview shows only pins whose
    //    label fits (no orphan circles), at full crisp opacity.
    map.addLayer({
      id: "gp-explore-pois",
      type: "symbol",
      source: "places",
      filter: ["all", explore, shownExp, pinExp, notSelected] as FilterSpecification,
      layout: {
        "icon-image": exploreIcon(dark.matches),
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          13.5,
          ["case", favExp, 0.98, filteredExp, 1.0, 0.85],
          16,
          ["case", favExp, 1.15, filteredExp, 1.18, 1.0],
          17.5,
          ["case", favExp, 1.22, filteredExp, 1.24, 1.1],
        ],
        "icon-padding": 5,
        "text-field": fields["gp-explore-pois"],
        "text-font": FONT_MEDIUM,
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 16.5, 12.2],
        "text-max-width": 8.5,
        "text-anchor": "top",
        "text-offset": [0, 0.85],
        "text-padding": 5,
        "text-optional": filtered,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: {
        "text-color": ["case", favExp, colors.fav, visited, colors.muted, colors.exploreLabel],
        ...halo,
      },
    });

    // 6. Buildings mode: number plates.
    map.addLayer({
      id: "gp-plates",
      type: "symbol",
      source: "places",
      filter: [
        "all",
        ["!", explore],
        active,
        shownExp,
        isBuilding,
        notSelected,
      ] as FilterSpecification,
      layout: {
        "icon-image": ["case", visited, "gp-plate-done", "gp-plate"],
        "icon-text-fit": "both",
        "text-field": ["get", "n"],
        "text-font": FONT_BOLD,
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 17, 12],
        "text-padding": 1,
        "icon-padding": 0,
        "symbol-sort-key": ["get", "v"],
      },
      paint: {
        "text-color": ["case", visited, GROUP_BY_KEY.b.color, "#ffffff"],
      },
    });

    // 6b. Optional utility overlays are added lazily once toggled on or after first idle.
    if (activeUtilities.size) ensureUtilitiesLayer();

    // 7. Give the selected label a second position when another label is in its way.
    map.addLayer({
      id: "gp-selected",
      type: "symbol",
      source: "places",
      filter: ["==", ["get", "sel"], 1],
      layout: {
        "text-field": fields["gp-selected"],
        "text-font": FONT_BOLD,
        "text-size": 13,
        "text-max-width": 10,
        // Under the dot, like Apple Maps; to the side when another label is in the way.
        "text-variable-anchor": ["top", "left", "right"],
        "text-radial-offset": 0.75,
      },
      paint: {
        "text-color": colors.selected,
        "text-halo-color": colors.haloStrong,
        "text-halo-width": 2,
      },
    });
  });

  function ensureUtilitiesLayer() {
    if (destroyed || !map.getSource("places") || map.getLayer("gp-utilities")) return;
    addUtilityImages(map);
    if (!map.getSource("utilities")) {
      map.addSource("utilities", { type: "geojson", data: utilityFeatures() });
    }
    map.addLayer(
      {
        id: "gp-utilities",
        type: "symbol",
        source: "utilities",
        layout: {
          "icon-image": ["concat", "gp-util-", ["get", "kind"]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.78, 16, 0.95, 18, 1.08],
          "icon-allow-overlap": true,
          "icon-padding": 1,
        },
      },
      map.getLayer("gp-selected") ? "gp-selected" : undefined,
    );
  }

  map.once("idle", () => {
    if (destroyed) return;
    mountScale();
    const enableDeferred = () => {
      if (destroyed) return;
      ensureUtilitiesLayer();
      setBasemap3d(map, true);
    };
    if (typeof requestIdleCallback === "function") {
      idleCallbackId = requestIdleCallback(enableDeferred, { timeout: 1500 });
    } else {
      idleTimeoutId = setTimeout(enableDeferred, 150);
    }
  });

  // Follow the system appearance: update basemap and overlay colours in place without reloading tiles.
  const applyTheme = () => {
    const night = dark.matches;
    const colors = palette(night);
    applyBasemapTheme(map, night);
    prewarmPinImages(map, night);
    const place = selectedPlace();
    if (place) callout.recolor(calloutColors(place));
    if (!map.getLayer("gp-names")) return;
    map.setPaintProperty("gp-names", "text-color", colors.name);
    map.setPaintProperty("gp-explore-buildings", "text-color", colors.buildingSubtle);
    map.setLayoutProperty("gp-spots", "icon-image", spotIcon(night));
    map.setPaintProperty("gp-spots", "text-color", [
      "case",
      ["==", ["get", "v"], 1],
      colors.muted,
      colors.label,
    ]);
    map.setLayoutProperty("gp-explore-pois", "icon-image", exploreIcon(night));
    map.setPaintProperty("gp-explore-pois", "text-color", [
      "case",
      ["==", ["get", "fav"], 1],
      colors.fav,
      ["==", ["get", "v"], 1],
      colors.muted,
      colors.exploreLabel,
    ]);
    map.setPaintProperty("gp-selected", "text-color", colors.selected);
    map.setPaintProperty("gp-selected", "text-halo-color", colors.haloStrong);
    for (const id of ["gp-names", "gp-spots", "gp-explore-pois", "gp-explore-buildings"])
      map.setPaintProperty(id, "text-halo-color", colors.halo);
  };
  dark.addEventListener("change", applyTheme);

  function isVisible(hit: MapGeoJSONFeature) {
    if (hit.layer.id === "gp-explore-buildings") return map.getZoom() >= 16.4;
    if (hit.layer.id !== "gp-dots") return true;
    return (hit.properties?.e === 0 && hit.properties?.a === 1) || map.getZoom() > 16.4;
  }

  function ownHitAt(geometry: PointLike | [PointLike, PointLike]): string | undefined {
    const hits = map.queryRenderedFeatures(geometry, { layers: INTERACTIVE }).filter(isVisible);
    const score = (f: (typeof hits)[number]) =>
      INTERACTIVE.indexOf(f.layer.id) - (f.properties?.a === 1 ? 10 : 0);
    return hits.sort((a, b) => score(a) - score(b))[0]?.properties?.id as string | undefined;
  }

  function utilityHitAt(geometry: PointLike | [PointLike, PointLike]): Utility | undefined {
    if (!activeUtilities.size || !map.getLayer("gp-utilities")) return undefined;
    const hit = map.queryRenderedFeatures(geometry, { layers: ["gp-utilities"] })[0];
    const id: unknown = hit?.properties?.id;
    return typeof id === "string" ? UTILITY_BY_ID.get(id) : undefined;
  }

  // Click and hover share the same point priority: exact own marker -> exact utility marker ->
  // (click only) 6 px tolerance around own/utility markers.
  map.on("click", (e: MapMouseEvent) => {
    if (!map.getSource("places")) return;
    const exactOwn = ownHitAt(e.point);
    if (exactOwn) {
      closeUtilityPopup();
      pick(exactOwn);
      return;
    }
    const exactUtility = utilityHitAt(e.point);
    if (exactUtility) {
      openUtilityPopup(exactUtility);
      return;
    }
    const box: [[number, number], [number, number]] = [
      [e.point.x - 6, e.point.y - 6],
      [e.point.x + 6, e.point.y + 6],
    ];
    const nearbyOwn = ownHitAt(box);
    if (nearbyOwn) {
      closeUtilityPopup();
      pick(nearbyOwn);
      return;
    }
    const nearbyUtility = utilityHitAt(box);
    if (nearbyUtility) openUtilityPopup(nearbyUtility);
  });

  // Derive hover cursor directly from rendered features at the pointer, avoiding stale leave state.
  map.on("mousemove", (e: MapMouseEvent) => {
    if (!map.getSource("places") || e.originalEvent.buttons) return;
    map.getCanvas().style.cursor = ownHitAt(e.point) || utilityHitAt(e.point) ? "pointer" : "";
  });
  const clearCursor = () => {
    map.getCanvas().style.cursor = "";
  };
  map.getCanvas().addEventListener("mouseleave", clearCursor);

  return {
    update(g, ids, sel, options = {}) {
      const nextFiltered = options.filtered ?? false;
      const nextOpen = options.openState ?? openState;
      const changedIds = options.changedIds ?? [];
      const selectionChanged = sel !== selected;
      const filteredChanged = nextFiltered !== filtered;
      const openChanged = nextOpen !== openState;
      if (
        g === group &&
        ids === shown &&
        !selectionChanged &&
        !filteredChanged &&
        !openChanged &&
        !changedIds.length
      )
        return;
      const source = map.getSource<GeoJSONSource>("places");
      const changes = new Set(changedIds);
      if (source) {
        if (g !== group) {
          for (const p of PLACES) {
            if (group === "all" || g === "all" || p.group === group || p.group === g)
              changes.add(p.id);
          }
        }
        if (ids !== shown) {
          for (const id of shown) if (!ids.has(id)) changes.add(id);
          for (const id of ids) if (!shown.has(id)) changes.add(id);
        }
        if (filteredChanged) {
          for (const p of PLACES) changes.add(p.id);
        }
        if (openChanged) {
          for (const p of PLACES) {
            if (p.kind !== "spot") continue;
            if ((openState.get(p.id) ?? 0) !== (nextOpen.get(p.id) ?? 0)) changes.add(p.id);
          }
        }
        if (selectionChanged) {
          if (selected) changes.add(selected);
          if (sel) changes.add(sel);
        }
      }
      const exploreChanged = (group === "all") !== (g === "all");
      const showBasemapTransitChanged =
        (group === "all" && !filtered) !== (g === "all" && !nextFiltered);
      group = g;
      shown = ids;
      selected = sel;
      filtered = nextFiltered;
      openState = nextOpen;
      if (map.getLayer("gp-spots")) {
        if (showBasemapTransitChanged) setBasemapTransit(map, group === "all" && !filtered);
        if (filteredChanged) {
          map.setLayoutProperty("gp-spots", "icon-allow-overlap", filtered);
          map.setLayoutProperty("gp-explore-pois", "text-optional", filtered);
        }
      }
      if (source && changes.size) {
        const update: GeoJSONFeatureDiff[] = [...changes].flatMap((id) => {
          const place = PLACE_BY_ID.get(id);
          if (!place) return [];
          return [
            {
              id: place.id,
              addOrUpdateProperties: Object.entries(featureProperties(place)).map(
                ([key, value]) => ({ key, value }),
              ),
            },
          ];
        });
        void source.updateData({ update });
      }
      if (selectionChanged || (selected && exploreChanged)) showSelected();
      else if (selected && changes.has(selected)) {
        const place = selectedPlace();
        if (place) callout.recolor(calloutColors(place));
      }
    },
    setLanguage(next) {
      if (next === lang) return;
      lang = next;
      applyBasemapLanguage(map, lang);
      if (map.getLayer("gp-selected"))
        for (const [id, field] of Object.entries(textFields(lang)))
          map.setLayoutProperty(id, "text-field", field);
      if (popupUtility) openUtilityPopup(popupUtility);
    },
    setUtilities(activeKinds) {
      activeUtilities = new Set(activeKinds);
      closeUtilityPopup();
      if (activeUtilities.size) ensureUtilitiesLayer();
      const source = map.getSource<GeoJSONSource>("utilities");
      if (source) void source.setData(utilityFeatures());
    },
    flyTo(id, padding) {
      const place = PLACE_BY_ID.get(id);
      if (!place) return;
      map.easeTo({
        center: [place.mapLon, place.mapLat],
        ...(padding ? { padding } : {}),
        zoom: Math.max(map.getZoom(), 17),
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700,
      });
    },
    reveal(id, padding) {
      const place = PLACE_BY_ID.get(id);
      if (!place) return;
      const { x, y } = map.project([place.mapLon, place.mapLat]);
      const { width, height } = map.getContainer().getBoundingClientRect();
      const margin = 48;
      const inside =
        x >= padding.left + margin &&
        x <= width - padding.right - margin &&
        y >= padding.top + margin &&
        y <= height - padding.bottom - margin;
      if (inside) return;
      map.easeTo({
        center: [place.mapLon, place.mapLat],
        padding,
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300,
      });
    },
    focus() {
      map.getCanvas().focus();
    },
    onPick(fn) {
      pick = fn;
    },
    onLocate(fn) {
      locate = fn;
    },
    onLocateError(fn) {
      locateError = fn;
    },
    locateMe() {
      return geolocate.trigger();
    },
    destroy() {
      destroyed = true;
      if (idleCallbackId !== undefined && typeof cancelIdleCallback === "function") {
        cancelIdleCallback(idleCallbackId);
      }
      if (idleTimeoutId !== undefined) clearTimeout(idleTimeoutId);
      closeUtilityPopup();
      dark.removeEventListener("change", applyTheme);
      map.getCanvas().removeEventListener("mouseleave", clearCursor);
      map.remove();
    },
  };
}
