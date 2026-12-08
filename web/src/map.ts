import mapboxgl from "mapbox-gl";
import type { ExpressionSpecification, FilterSpecification, MapMouseEvent } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import type { Feature, FeatureCollection, Point } from "geojson";
import {
  GROUP_BY_KEY,
  GROUPS,
  PLACE_BY_ID,
  HIDDEN_MAPBOX_IDS,
  PLACE_BY_MAPBOX_ID,
  PLACES,
  buildingByNumber,
  buildingMaki,
  isLandmark,
  isUtilityBuilding,
  matchMapboxPoi,
  spotMaki,
} from "./data";
import type { GroupKey, Place, ViewKey } from "./data";
import { createCallout } from "./callout";
import { exploreRank, whereLabel } from "./checklist";
import type { OpenCode } from "./checklist";
import { openStatus } from "./hours";
import { MESSAGES } from "./i18n";
import type { Lang } from "./i18n";
import { CHECK_PATH, GLYPHS } from "./icons";
import type { GlyphKey } from "./icons";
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

// Frame every place on first load.
const CAMPUS_BOUNDS: [[number, number], [number, number]] = [
  [Math.min(...PLACES.map((p) => p.mapLon)), Math.min(...PLACES.map((p) => p.mapLat))],
  [Math.max(...PLACES.map((p) => p.mapLon)), Math.max(...PLACES.map((p) => p.mapLat))],
];

// Generous pan boundary (~2.5 km around Gwanak campus) to prevent wasted off-campus tile fetches.
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [CAMPUS_BOUNDS[0][0] - 0.025, CAMPUS_BOUNDS[0][1] - 0.025],
  [CAMPUS_BOUNDS[1][0] + 0.025, CAMPUS_BOUNDS[1][1] + 0.025],
];

// Standard draws its POI labels in DIN Pro; ours match.
const FONT_MEDIUM = ["DIN Pro Medium", "Arial Unicode MS Regular"];
const FONT_BOLD = ["DIN Pro Bold", "Arial Unicode MS Bold"];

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
    ...EXPLORE_FAMILIES.flatMap((fam) => [fam, pick(fam)]),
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

/** A spot's icon from Mapbox's own icon set, coloured by its place group. */
function spotIcon(night: boolean): ExpressionSpecification {
  const maki = ["get", "maki"];
  const color = byGroup((key) => groupColor(key, night));
  const visitedColor = byGroup((key) => GROUP_BY_KEY[key].color);
  // At night Mapbox draws a dark glyph and rim on a light disc.
  const ink = night ? "#0d0d0d" : "#ffffff";
  // Mapbox clears "icon-stroke" for circle icons; without it, store icons draw a white fill.
  const clear = "rgba(0,0,0,0)";
  return [
    "case",
    ["==", ["get", "v"], 1],
    // Visited: a white disc with a coloured glyph and rim (uses base colour for contrast on white).
    [
      "image",
      maki,
      {
        params: {
          background: "#ffffff",
          icon: visitedColor,
          "background-stroke": visitedColor,
          "icon-stroke": clear,
        },
      },
    ],
    [
      "image",
      maki,
      { params: { background: color, icon: ink, "background-stroke": ink, "icon-stroke": clear } },
    ],
  ] as unknown as ExpressionSpecification;
}

/** Explore icon: Apple Maps-inspired luminous semantic colours (favourites in gold). */
function exploreIcon(night: boolean): ExpressionSpecification {
  const maki = ["get", "maki"];
  const color = byFamily((fam) =>
    night ? EXPLORE_PALETTE[fam].iconNight : EXPLORE_PALETTE[fam].icon,
  );
  const visitedColor = byFamily((fam) => EXPLORE_PALETTE[fam].icon);
  const fav = night ? "#ffc93d" : "#f5a600";
  const favVisited = "#e09600";
  const ink = night ? "#0d0d0d" : "#ffffff";
  const clear = "rgba(0,0,0,0)";
  return [
    "case",
    ["all", ["==", ["get", "fav"], 1], ["==", ["get", "v"], 1]],
    [
      "image",
      maki,
      {
        params: {
          background: "#ffffff",
          icon: favVisited,
          "background-stroke": favVisited,
          "icon-stroke": clear,
        },
      },
    ],
    ["==", ["get", "fav"], 1],
    [
      "image",
      maki,
      { params: { background: fav, icon: ink, "background-stroke": ink, "icon-stroke": clear } },
    ],
    ["==", ["get", "v"], 1],
    [
      "image",
      maki,
      {
        params: {
          background: "#ffffff",
          icon: visitedColor,
          "background-stroke": visitedColor,
          "icon-stroke": clear,
        },
      },
    ],
    [
      "image",
      maki,
      { params: { background: color, icon: ink, "background-stroke": ink, "icon-stroke": clear } },
    ],
  ] as unknown as ExpressionSpecification;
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
    ...GROUPS.flatMap((g) => [g.key, pick(g.key)]),
    "#555",
  ] as ExpressionSpecification;

// ---------- marker images ----------
// Spot icons come from Mapbox's own icon set (the style's sprite). These are the extras:
// small dots and building number plates. Drawn once at 2×.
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

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  key: GlyphKey,
  cx: number,
  cy: number,
  size: number,
) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 15, size / 15);
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- CanvasRenderingContext2D.fill(Path2D), not Array.prototype.fill
  ctx.fill(new Path2D(GLYPHS[key]));
  ctx.restore();
}

function addImages(map: mapboxgl.Map) {
  const add = (
    id: string,
    data: ImageData,
    options: Parameters<mapboxgl.Map["addImage"]>[2] = {},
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
}

function addUtilityImages(map: mapboxgl.Map) {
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

// Mapbox's own points of interest. Many are our places too (`mb` in the dataset).
const POI = { featuresetId: "poi", importId: "basemap" } as const;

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
  token: string,
  store: MarkStore,
  inset: Padding,
  onLoadError: (failed: boolean) => void,
  /** The Standard style JSON, if it was fetched ahead. */
  standard: mapboxgl.StyleSpecification | null = null,
  initialLang: Lang = "en",
  /** Direct place URL landing target; initializes the camera directly instead of fitting campus bounds first. */
  initialPlaceId?: string | null,
): CampusMap {
  let lang = initialLang;
  const initialPlace = initialPlaceId ? PLACE_BY_ID.get(initialPlaceId) : undefined;
  const initialCamera: Partial<
    Pick<mapboxgl.MapOptions, "center" | "zoom" | "bounds" | "fitBoundsOptions">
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

  const map = new mapboxgl.Map({
    container,
    accessToken: token,
    // The basemap's own labels (streets, Mapbox points of interest) in the app's language.
    language: lang,
    // Standard as an import, so that our own layers can use its icon set (the sprite). With
    // the same sprite URL as the import, the icon set downloads once.
    style: {
      version: 8,
      sprite:
        (typeof standard?.sprite === "string" && standard.sprite) ||
        "mapbox://sprites/mapbox/standard",
      glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
      imports: [
        {
          id: "basemap",
          url: "mapbox://styles/mapbox/standard",
          ...(standard ? { data: standard } : {}),
          // Defer heavy 3D objects until after the initial viewport renders.
          config: { lightPreset: dark.matches ? "night" : "day", show3dObjects: false },
        },
      ],
      sources: {},
      layers: [],
    },
    ...initialCamera,
    maxBounds: MAX_BOUNDS,
    pitch: 30,
    hash: false,
  });
  if (initialPlace) map.setPadding(inset);
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "top-right");
  const geolocate = new mapboxgl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: true,
    showUserHeading: true,
  });
  map.addControl(geolocate, "top-right");
  let destroyed = false;
  let scaleMounted = false;
  function mountScale() {
    if (scaleMounted || destroyed) return;
    scaleMounted = true;
    map.addControl(new mapboxgl.ScaleControl({ unit: "metric" }), "bottom-right");
  }
  let idleCallbackId: number | undefined;
  let idleTimeoutId: ReturnType<typeof setTimeout> | undefined;
  map.on("error", () => {
    if (!map.getSource("places")) onLoadError(true);
  });

  let pick: (id: string) => void = () => {};
  let locate: (lat: number, lon: number) => void = () => {};
  let locateError: () => void = () => {};
  geolocate.on("geolocate", (e: GeolocationPosition) =>
    locate(e.coords.latitude, e.coords.longitude),
  );
  geolocate.on("error", () => locateError());

  let group: ViewKey = "all";
  let shown: ReadonlySet<string> = new Set();
  let selected: string | null = null;
  let filtered = false;
  let openState: ReadonlyMap<string, OpenCode> = new Map();
  let activeUtilities: ReadonlySet<UtilityKind> = new Set();
  let utilityPopup: mapboxgl.Popup | null = null;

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

    utilityPopup = new mapboxgl.Popup({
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

  function feature(p: Place): Feature<Point> {
    const mark = store.get(p.id);
    const fav = mark.s ? 1 : 0;
    const open = openState.get(p.id) ?? 0;
    const landmark = isLandmark(p) ? 1 : 0;
    const explore = group === "all" ? 1 : 0;
    const pin = p.kind === "spot" || landmark || fav || filtered ? 1 : 0;
    return {
      type: "Feature",
      id: p.id,
      geometry: { type: "Point", coordinates: [p.mapLon, p.mapLat] },
      properties: {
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
      },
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

  // Always hide Mapbox's own POIs for places in our dataset so our layers control visibility
  // and visual hierarchy in both Explore and category views (without basemap clutter popping
  // back at full size when filtering by category). Also remember fallback-matched Mapbox IDs
  // so rotated IDs stay hidden across style reloads.
  const dynamicPoiIds = new Set<number>();
  function setPoiHidden(id: number, hide: boolean) {
    // The typings ask for a whole TargetFeature, but Mapbox reads only `id` and `target`.
    const poi = { id, target: POI } as unknown as Parameters<typeof map.setFeatureState>[0];
    map.setFeatureState(poi, { hide });
  }

  // Standard takes the language from the map's `language` option. A Standard version with a
  // `language` config option also gets it there.
  function setBasemapLanguage() {
    const schema = (standard as { schema?: Record<string, unknown> } | null)?.schema;
    if (!schema || !Object.hasOwn(schema, "language")) return;
    try {
      map.setConfigProperty("basemap", "language", lang);
    } catch {
      // The map option already set the language.
    }
  }

  map.on("style.load", () => {
    onLoadError(false);
    setBasemapLanguage();
    const fields = textFields(lang);
    addImages(map);
    const data: FeatureCollection<Point> = {
      type: "FeatureCollection",
      features: PLACES.map(feature),
    };
    map.addSource("places", { type: "geojson", data, dynamic: true });
    for (const id of PLACE_BY_MAPBOX_ID.keys()) setPoiHidden(id, true);
    for (const id of dynamicPoiIds) setPoiHidden(id, true);
    for (const id of HIDDEN_MAPBOX_IDS) setPoiHidden(id, true);
    // Keep basemap POI labels only in the unfiltered Explore overview; in category or filtered
    // views they compete visually with the matching places.
    map.setConfigProperty("basemap", "showPointOfInterestLabels", group === "all" && !filtered);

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
      "text-emissive-strength": 1,
    } as const;

    // 1. Dots: fallback under active markers, and subtle close-up dots for other spots (unfiltered).
    map.addLayer({
      id: "gp-dots",
      type: "symbol",
      source: "places",
      slot: "top",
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
        "icon-emissive-strength": 1,
      },
    });

    // 2. Context buildings: subtle architectural labels that fade in only when zoomed in,
    //    appending the building number at street zoom. Placed before POI layers so spots always win.
    map.addLayer({
      id: "gp-explore-buildings",
      type: "symbol",
      source: "places",
      slot: "top",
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
      slot: "top",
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
      slot: "top",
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
        "icon-emissive-strength": 1,
      },
    });

    // 5. Explore POIs: ranked spots, iconic landmarks, favourites, and search matches.
    //    Favourites, open spots and landmarks win collisions; overview shows only pins whose
    //    label fits (no orphan circles), at full crisp opacity.
    map.addLayer({
      id: "gp-explore-pois",
      type: "symbol",
      source: "places",
      slot: "top",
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
        "icon-emissive-strength": 1,
      },
    });

    // 6. Buildings mode: number plates.
    map.addLayer({
      id: "gp-plates",
      type: "symbol",
      source: "places",
      slot: "top",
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
        "text-emissive-strength": 1,
        "icon-emissive-strength": 1,
      },
    });

    // 6b. Optional utility overlays are added lazily once toggled on or after first idle.
    if (activeUtilities.size) ensureUtilitiesLayer();

    // 7. Give the selected label a second position when another label is in its way.
    map.addLayer({
      id: "gp-selected",
      type: "symbol",
      source: "places",
      slot: "top",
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
        "text-emissive-strength": 1,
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
        slot: "top",
        layout: {
          "icon-image": ["concat", "gp-util-", ["get", "kind"]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.78, 16, 0.95, 18, 1.08],
          "icon-allow-overlap": true,
          "icon-padding": 1,
        },
        paint: {
          "icon-emissive-strength": 1,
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
      map.setConfigProperty("basemap", "show3dObjects", true);
    };
    if (typeof requestIdleCallback === "function") {
      idleCallbackId = requestIdleCallback(enableDeferred, { timeout: 1500 });
    } else {
      idleTimeoutId = setTimeout(enableDeferred, 150);
    }
  });

  // Follow the system appearance: the night basemap and light label text in dark mode.
  const applyTheme = () => {
    const night = dark.matches;
    const colors = palette(night);
    map.setConfigProperty("basemap", "lightPreset", night ? "night" : "day");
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

  function isVisible(hit: mapboxgl.MapboxGeoJSONFeature) {
    if (hit.layer?.id === "gp-explore-buildings") return map.getZoom() >= 16.4;
    if (hit.layer?.id !== "gp-dots") return true;
    return (hit.properties?.e === 0 && hit.properties?.a === 1) || map.getZoom() > 16.4;
  }

  // Cache runtime fallback resolutions per Mapbox feature ID.
  const poiFallbackCache = new Map<number, Place | null>();
  function poiNumericId(feature: mapboxgl.TargetFeature | undefined): number | undefined {
    const rawId = feature?.id;
    if (rawId === undefined) return undefined;
    const id = Number(rawId);
    return Number.isFinite(id) ? id : undefined;
  }
  function resolvePoiFeature(
    feature: mapboxgl.TargetFeature | undefined,
    fallbackLngLat: mapboxgl.LngLat,
  ): Place | undefined {
    const validId = poiNumericId(feature);
    if (validId !== undefined) {
      const exact = PLACE_BY_MAPBOX_ID.get(validId);
      if (exact) return exact;
      if (poiFallbackCache.has(validId)) return poiFallbackCache.get(validId) ?? undefined;
    }
    const props = (feature?.properties ?? {}) as Record<string, unknown>;
    const names = [props.name, props.name_en, props.name_ko].filter(
      (v): v is string => typeof v === "string" && v.length > 0,
    );
    const geom = feature?.geometry;
    const [lon, lat] =
      geom?.type === "Point"
        ? (geom.coordinates as [number, number])
        : [fallbackLngLat.lng, fallbackLngLat.lat];
    const matched = matchMapboxPoi({
      id: validId,
      names,
      lat,
      lon,
      class: typeof props.class === "string" ? props.class : undefined,
      maki: typeof props.maki === "string" ? props.maki : undefined,
    });
    if (validId !== undefined) poiFallbackCache.set(validId, matched ?? null);
    return matched;
  }
  function rememberDynamicPoi(feature: mapboxgl.TargetFeature) {
    const validId = poiNumericId(feature);
    if (validId === undefined || PLACE_BY_MAPBOX_ID.has(validId)) return;
    dynamicPoiIds.add(validId);
    setPoiHidden(validId, true);
  }
  function ownHitAt(
    geometry: mapboxgl.PointLike | [mapboxgl.PointLike, mapboxgl.PointLike],
  ): string | undefined {
    const hits = map.queryRenderedFeatures(geometry, { layers: INTERACTIVE }).filter(isVisible);
    const score = (f: (typeof hits)[number]) =>
      INTERACTIVE.indexOf(f.layer?.id ?? "") - (f.properties?.a === 1 ? 10 : 0);
    return hits.sort((a, b) => score(a) - score(b))[0]?.properties?.id as string | undefined;
  }
  function poiHitAt(
    e: MapMouseEvent,
  ): { place: Place; feature: mapboxgl.TargetFeature } | undefined {
    for (const feature of map.queryRenderedFeatures(e.point, { target: POI })) {
      const place = resolvePoiFeature(feature, e.lngLat);
      if (place) return { place, feature };
    }
    return undefined;
  }

  function utilityHitAt(
    geometry: mapboxgl.PointLike | [mapboxgl.PointLike, mapboxgl.PointLike],
  ): Utility | undefined {
    if (!activeUtilities.size || !map.getLayer("gp-utilities")) return undefined;
    const hit = map.queryRenderedFeatures(geometry, { layers: ["gp-utilities"] })[0];
    const id: unknown = hit?.properties?.id;
    return typeof id === "string" ? UTILITY_BY_ID.get(id) : undefined;
  }

  // Click and hover share the same point priority: exact own marker -> exact utility marker ->
  // exact basemap POI -> (click only) 6 px tolerance around own/utility markers.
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
    const poi = poiHitAt(e);
    if (poi) {
      closeUtilityPopup();
      rememberDynamicPoi(poi.feature);
      pick(poi.place.id);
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
    map.getCanvas().style.cursor =
      ownHitAt(e.point) || utilityHitAt(e.point) || poiHitAt(e) ? "pointer" : "";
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
      const source = map.getSource<mapboxgl.GeoJSONSource>("places");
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
      const showBasemapPoisChanged =
        (group === "all" && !filtered) !== (g === "all" && !nextFiltered);
      group = g;
      shown = ids;
      selected = sel;
      filtered = nextFiltered;
      openState = nextOpen;
      if (map.getLayer("gp-spots")) {
        if (showBasemapPoisChanged) {
          map.setConfigProperty(
            "basemap",
            "showPointOfInterestLabels",
            group === "all" && !filtered,
          );
        }
        if (filteredChanged) {
          map.setLayoutProperty("gp-spots", "icon-allow-overlap", filtered);
          map.setLayoutProperty("gp-explore-pois", "text-optional", filtered);
        }
      }
      if (source && changes.size) {
        const places = [...changes].flatMap((id) => PLACE_BY_ID.get(id) ?? []);
        source.updateData({ type: "FeatureCollection", features: places.map(feature) });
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
      map.setLanguage(lang);
      setBasemapLanguage();
      if (map.getLayer("gp-selected"))
        for (const [id, field] of Object.entries(textFields(lang)))
          map.setLayoutProperty(id, "text-field", field);
      if (popupUtility) openUtilityPopup(popupUtility);
    },
    setUtilities(activeKinds) {
      activeUtilities = new Set(activeKinds);
      closeUtilityPopup();
      if (activeUtilities.size) ensureUtilitiesLayer();
      const source = map.getSource<mapboxgl.GeoJSONSource>("utilities");
      if (source) source.setData(utilityFeatures());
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
