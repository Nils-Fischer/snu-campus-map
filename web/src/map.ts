import mapboxgl, {
  type ExpressionSpecification,
  type FilterSpecification,
  type MapMouseEvent,
} from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import type { Feature, FeatureCollection, Point } from "geojson";
import { GROUP_BY_KEY, GROUPS, PLACE_BY_ID, PLACES, type GroupKey, type Place } from "./data";
import { CHECK_PATH, GLYPHS, type GlyphKey } from "./icons";
import type { MarkStore } from "./store";

// Frame every place on first load.
const CAMPUS_BOUNDS: [[number, number], [number, number]] = [
  [Math.min(...PLACES.map((p) => p.mapLon)), Math.min(...PLACES.map((p) => p.mapLat))],
  [Math.max(...PLACES.map((p) => p.mapLon)), Math.max(...PLACES.map((p) => p.mapLat))],
];

// Standard draws its POI labels in DIN Pro; ours match.
const FONT_MEDIUM = ["DIN Pro Medium", "Arial Unicode MS Regular"];
const FONT_BOLD = ["DIN Pro Bold", "Arial Unicode MS Bold"];

/** Darker shade of a hex colour, for map label text on the light basemap. */
function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v * (1 - amount));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Lighter tint of a hex colour, for map label text on the night basemap. */
function tint(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * amount);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Label colours for the day (light mode) and night (dark mode) basemap. */
function palette(night: boolean) {
  return {
    label: byGroup((_, color) => (night ? tint(color, 0.5) : shade(color, 0.18))),
    name: night ? tint(GROUP_BY_KEY.b.color, 0.55) : shade(GROUP_BY_KEY.b.color, 0.25),
    muted: night ? "#9ca3af" : "#6b7280",
    halo: night ? "rgba(16,18,24,0.92)" : "rgba(255,255,255,0.95)",
    haloStrong: night ? "#101218" : "#ffffff",
  };
}

const byGroup = (pick: (key: GroupKey, color: string) => string): ExpressionSpecification =>
  [
    "match",
    ["get", "group"],
    ...GROUPS.flatMap((g) => [g.key, pick(g.key, g.color)]),
    "#555",
  ] as ExpressionSpecification;

// ---------- marker images ----------
// Drawn once at 2× and registered with addImage. They copy the Standard style's POI
// marker: a filled circle with a white Maki glyph and a thin white rim.
const PR = 2;

function draw(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w * PR;
  canvas.height = h * PR;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(PR, PR);
  paint(ctx);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function glyph(ctx: CanvasRenderingContext2D, key: GlyphKey, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 15, size / 15);
  ctx.fill(new Path2D(GLYPHS[key]));
  ctx.restore();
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

function addImages(map: mapboxgl.Map) {
  const add = (
    id: string,
    data: ImageData,
    options: Parameters<mapboxgl.Map["addImage"]>[2] = {},
  ) => {
    if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: PR, ...options });
  };
  const S = 22;
  const c = S / 2;
  const glyphsByGroup = new Map<GroupKey, Set<GlyphKey>>();
  for (const p of PLACES) {
    if (!glyphsByGroup.has(p.group)) glyphsByGroup.set(p.group, new Set());
    glyphsByGroup.get(p.group)!.add(p.glyph);
  }
  for (const g of GROUPS) {
    // To visit: solid disc with the category glyph.
    for (const key of glyphsByGroup.get(g.key) ?? []) {
      add(
        `gp-${g.key}-${key}`,
        draw(S, S, (ctx) => {
          ctx.beginPath();
          ctx.arc(c, c, 9.4, 0, Math.PI * 2);
          ctx.fillStyle = g.color;
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
          ctx.fillStyle = "#fff";
          glyph(ctx, key, c, c, 10.5);
        }),
      );
    }
    // Visited: white disc, coloured rim and tick, like a stamp.
    add(
      `gp-${g.key}-done`,
      draw(S, S, (ctx) => {
        ctx.beginPath();
        ctx.arc(c, c, 9.6, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(c, c, 8.4, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = g.color;
        ctx.stroke();
        tick(ctx, c, c + 0.3, 12, 2.1);
      }),
    );
    // Small dots for places outside the active group, and under every active marker.
    add(
      `gp-dot-${g.key}`,
      draw(10, 10, (ctx) => {
        ctx.beginPath();
        ctx.arc(5, 5, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = g.color;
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
        ctx.strokeStyle = g.color;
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

// ---------- map ----------
export type CampusMap = {
  update(
    group: GroupKey,
    shownIds: ReadonlySet<string>,
    selected: string | null,
    changedIds?: readonly string[],
  ): void;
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

const INTERACTIVE = ["gp-plates", "gp-spots", "gp-names", "gp-dots"];

export function createMap(
  container: HTMLElement,
  token: string,
  store: MarkStore,
  inset: Padding = { top: 0, right: 0, bottom: 0, left: 0 },
): CampusMap {
  const map = new mapboxgl.Map({
    container,
    accessToken: token,
    style: "mapbox://styles/mapbox/standard",
    config: { basemap: { lightPreset: dark.matches ? "night" : "day" } },
    bounds: CAMPUS_BOUNDS,
    fitBoundsOptions: {
      padding: {
        top: 24 + inset.top,
        right: 24 + inset.right,
        bottom: 24 + inset.bottom,
        left: 24 + inset.left,
      },
    },
    pitch: 30,
    hash: false,
  });
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "top-right");
  const geolocate = new mapboxgl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: true,
    showUserHeading: true,
  });
  map.addControl(geolocate, "top-right");
  map.addControl(new mapboxgl.ScaleControl({ unit: "metric" }), "bottom-right");
  const status = document.createElement("p");
  status.className = "map-error";
  status.setAttribute("role", "status");
  status.textContent = "The map could not load.";
  map.on("error", () => {
    if (!map.getSource("places")) container.append(status);
  });

  let pick: (id: string) => void = () => {};
  let locate: (lat: number, lon: number) => void = () => {};
  let locateError: () => void = () => {};
  geolocate.on("geolocate", (e: GeolocationPosition) =>
    locate(e.coords.latitude, e.coords.longitude),
  );
  geolocate.on("error", () => locateError());

  let group: GroupKey = "b";
  let shown: ReadonlySet<string> = new Set();
  let selected: string | null = null;

  // The selected place gets Mapbox's own marker, so it reads as "you are looking here".
  let pin: mapboxgl.Marker | null = null;
  let pinColor = "";

  function feature(p: Place): Feature<Point> {
    return {
      type: "Feature",
      id: p.id,
      geometry: { type: "Point", coordinates: [p.mapLon, p.mapLat] },
      properties: {
        id: p.id,
        kind: p.kind,
        group: p.group,
        glyph: p.glyph,
        n: p.n ?? "",
        name: p.name,
        v: store.get(p.id).v ? 1 : 0,
        a: p.group === group ? 1 : 0,
        s: shown.has(p.id) ? 1 : 0,
        sel: p.id === selected ? 1 : 0,
      },
    };
  }

  function movePin() {
    const place = selected ? PLACE_BY_ID.get(selected) : undefined;
    if (place) {
      const color = GROUP_BY_KEY[place.group].color;
      if (color !== pinColor || !pin) {
        pin?.remove();
        pin = new mapboxgl.Marker({ color, anchor: "bottom" });
        pin.getElement().classList.add("gp-pin");
        pinColor = color;
      }
      pin.setLngLat([place.mapLon, place.mapLat]);
      if (!pin.getElement().isConnected) pin.addTo(map);
    } else {
      pin?.remove();
    }
  }

  map.on("style.load", () => {
    status.remove();
    addImages(map);
    const data: FeatureCollection<Point> = {
      type: "FeatureCollection",
      features: PLACES.map(feature),
    };
    map.addSource("places", { type: "geojson", data, dynamic: true });

    const active: ExpressionSpecification = ["==", ["get", "a"], 1];
    const shownExp: ExpressionSpecification = ["==", ["get", "s"], 1];
    const visited: ExpressionSpecification = ["==", ["get", "v"], 1];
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

    // 1. Dots: spots of other groups (close up only) and a fallback under each active marker,
    //    so a place hidden by label collision still shows where it is.
    map.addLayer({
      id: "gp-dots",
      type: "symbol",
      source: "places",
      slot: "top",
      filter: [
        "all",
        // Buildings outside the active group are already drawn by the basemap.
        ["any", ["all", ["!", active], ["!", isBuilding]], ["all", active, shownExp]],
        notSelected,
      ] as FilterSpecification,
      layout: {
        "icon-image": ["concat", "gp-dot-", ["get", "group"], ["case", visited, "-done", ""]],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.75, 17, 1, 19, 1.25],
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
          ["case", active, 1, 0],
          17.2,
          ["case", active, 1, 0.75],
        ],
        "icon-emissive-strength": 1,
      },
    });

    // 2. Building names under their number plates, once there is room.
    map.addLayer({
      id: "gp-names",
      type: "symbol",
      source: "places",
      slot: "top",
      minzoom: 16.4,
      filter: ["all", active, shownExp, isBuilding, notSelected] as FilterSpecification,
      layout: {
        "text-field": ["get", "name"],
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

    // 3. Spots of the active group: Standard-style POI marker plus label.
    map.addLayer({
      id: "gp-spots",
      type: "symbol",
      source: "places",
      slot: "top",
      filter: ["all", active, shownExp, ["!", isBuilding], notSelected] as FilterSpecification,
      layout: {
        "icon-image": [
          "case",
          visited,
          ["concat", "gp-", ["get", "group"], "-done"],
          ["concat", "gp-", ["get", "group"], "-", ["get", "glyph"]],
        ],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.72, 16, 0.88, 18, 1.05],
        "icon-padding": 1,
        "text-field": ["step", ["zoom"], "", 15.8, ["get", "name"]],
        "text-font": FONT_MEDIUM,
        "text-size": 12,
        "text-max-width": 8,
        "text-anchor": "top",
        "text-offset": [0, 0.85],
        "text-padding": 3,
        "text-optional": true,
        // Places still to visit win collisions.
        "symbol-sort-key": ["get", "v"],
      },
      paint: {
        "text-color": ["case", visited, colors.muted, labelColor],
        ...halo,
        "icon-emissive-strength": 1,
      },
    });

    // 4. Buildings: number plates.
    map.addLayer({
      id: "gp-plates",
      type: "symbol",
      source: "places",
      slot: "top",
      filter: ["all", active, shownExp, isBuilding, notSelected] as FilterSpecification,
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

    // 5. Give the selected label a second position when another label is in its way.
    map.addLayer({
      id: "gp-selected",
      type: "symbol",
      source: "places",
      slot: "top",
      filter: ["==", ["get", "sel"], 1],
      layout: {
        "text-field": [
          "case",
          isBuilding,
          ["concat", ["get", "n"], "  ", ["get", "name"]],
          ["get", "name"],
        ],
        "text-font": FONT_BOLD,
        "text-size": 13,
        "text-max-width": 10,
        "text-variable-anchor": ["top", "left", "right"],
        "text-radial-offset": 0.4,
      },
      paint: {
        "text-color": labelColor,
        "text-halo-color": colors.haloStrong,
        "text-halo-width": 2,
        "text-emissive-strength": 1,
      },
    });
  });

  // Follow the system appearance: the night basemap and light label text in dark mode.
  const applyTheme = () => {
    const night = dark.matches;
    const colors = palette(night);
    map.setConfigProperty("basemap", "lightPreset", night ? "night" : "day");
    if (!map.getLayer("gp-names")) return;
    map.setPaintProperty("gp-names", "text-color", colors.name);
    map.setPaintProperty("gp-spots", "text-color", [
      "case",
      ["==", ["get", "v"], 1],
      colors.muted,
      colors.label,
    ]);
    map.setPaintProperty("gp-selected", "text-color", colors.label);
    map.setPaintProperty("gp-selected", "text-halo-color", colors.haloStrong);
    for (const id of ["gp-names", "gp-spots"])
      map.setPaintProperty(id, "text-halo-color", colors.halo);
  };
  dark.addEventListener("change", applyTheme);

  function isVisible(hit: mapboxgl.MapboxGeoJSONFeature) {
    return hit.layer?.id !== "gp-dots" || hit.properties?.a === 1 || map.getZoom() > 16.4;
  }

  map.on("click", (e: MapMouseEvent) => {
    if (!map.getSource("places")) return;
    const box: [[number, number], [number, number]] = [
      [e.point.x - 6, e.point.y - 6],
      [e.point.x + 6, e.point.y + 6],
    ];
    const hits = map.queryRenderedFeatures(box, { layers: INTERACTIVE }).filter(isVisible);
    const score = (f: (typeof hits)[number]) =>
      INTERACTIVE.indexOf(f.layer?.id ?? "") - (f.properties?.a === 1 ? 10 : 0);
    const hit = hits.sort((a, b) => score(a) - score(b))[0];
    const id = hit?.properties?.id as string | undefined;
    if (id) pick(id);
  });
  map.on("mousemove", INTERACTIVE, (e) => {
    map.getCanvas().style.cursor = e.features?.some(isVisible) ? "pointer" : "";
  });
  map.on("mouseleave", INTERACTIVE, () => (map.getCanvas().style.cursor = ""));

  return {
    update(g, ids, sel, changedIds = []) {
      const selectionChanged = sel !== selected;
      if (g === group && ids === shown && !selectionChanged && !changedIds.length) return;
      const source = map.getSource<mapboxgl.GeoJSONSource>("places");
      const changes = new Set(changedIds);
      if (source) {
        if (g !== group) {
          for (const p of PLACES) if (p.group === group || p.group === g) changes.add(p.id);
        }
        if (selectionChanged) {
          if (selected) changes.add(selected);
          if (sel) changes.add(sel);
        }
      }
      group = g;
      shown = ids;
      selected = sel;
      if (source && changes.size) {
        const features = [...changes].map((id) => feature(PLACE_BY_ID.get(id)!));
        source.updateData({ type: "FeatureCollection", features });
      }
      if (selectionChanged) movePin();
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
      dark.removeEventListener("change", applyTheme);
      pin?.remove();
      map.remove();
    },
  };
}
