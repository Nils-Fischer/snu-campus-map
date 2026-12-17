/* The basemap: Protomaps layers over self-hosted tiles and fonts, in the calm day/night palette of
   Mapbox Standard. The style is built here, so the page fetches no style, sprite or TileJSON.
   Switching theme or language mutates layers in place so no tiles reload. */
import { layers as protomapsLayers } from "@protomaps/basemaps";
import type { Flavor } from "@protomaps/basemaps";
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  LightSpecification,
  StyleSpecification,
} from "@maplibre/maplibre-gl-style-spec";
import type { Lang } from "./i18n";
import { TILE_BOUNDS, TILE_MAXZOOM, TILE_MINZOOM } from "./tiles";

const SOURCE = "protomaps";
const FONT_REGULAR = ["Noto Sans Regular"];

/** Icons for transit stops. src/map.ts draws them, so the style needs no sprite. */
export const TRANSIT_ICONS = { bus: "gp-transit-bus", rail: "gp-transit-rail" } as const;

// Shields, one-way arrows and POI icons need a sprite. Addresses, oceans and islands never show.
const DROPPED_LAYERS = new Set([
  "landcover",
  "landuse_urban_green",
  "roads_shields",
  "roads_oneway",
  "address_label",
  "pois",
  "earth_label_islands",
  "water_label_ocean",
  "places_country",
]);

// Mapbox Standard draws green cover above broad areas, so a campus shows its lawns.
// These fills move to just above the land, under every park, wood and lawn.
const GROUND_LAYERS = [
  "landuse_residential",
  "landuse_hospital",
  "landuse_industrial",
  "landuse_school",
];

const CAMPUS_FILTER: FilterSpecification = [
  "in",
  ["get", "kind"],
  ["literal", ["school", "university", "college", "kindergarten"]],
];

// Bus stops crowd the campus overview, so they appear only from street zoom. Stations stay.
const TRANSIT_FILTER: FilterSpecification = [
  "step",
  ["zoom"],
  ["==", ["get", "kind"], "station"],
  16.5,
  ["in", ["get", "kind"], ["literal", ["station", "bus_stop"]]],
];

// Green cover, sports grounds and bare ground share one fill, coloured by kind in paintPatches.
const GREEN_KINDS = [
  "national_park",
  "park",
  "protected_area",
  "nature_reserve",
  "golf_course",
  "garden",
  "dog_park",
  "zoo",
  "cemetery",
  "forest",
  "wood",
  "scrub",
  "grassland",
  "grass",
  "meadow",
  "village_green",
  "allotments",
  "pitch",
  "playground",
  "track",
  "sand",
  "beach",
  "bare_rock",
  "glacier",
  "military",
  "naval_base",
  "airfield",
];

const LOCALIZED_LABEL_LAYERS = [
  "water_waterway_label",
  "water_label_lakes",
  "roads_labels_minor",
  "roads_labels_major",
  "pois_transit",
  "places_subplace",
  "places_locality",
  "places_region",
] as const;

type Palette = ReturnType<typeof basemapPalette>;

function basemapPalette(night: boolean) {
  return {
    ground: night ? "#141923" : "#f3f2ee",
    residential: night ? "#181e2a" : "#eeede8",
    campus: night ? "#1b2029" : "#ede5d2",
    park: night ? "#1a2d28" : "#d7f3c6",
    parkLine: night ? "#243f36" : "rgba(150, 205, 140, 0.55)",
    wood: night ? "#172923" : "#bae5ae",
    grass: night ? "#1b2e26" : "#d7f3c6",
    pitch: night ? "#1d322a" : "#c8ebb9",
    cemetery: night ? "#1b2826" : "#d7e3cf",
    hospital: night ? "#281e27" : "#f4e6e8",
    sand: night ? "#26251f" : "#efe9d2",
    glacier: night ? "#233040" : "#e5eff0",
    aeroway: night ? "#1e2432" : "#e5e4e0",
    water: night ? "#122a47" : "#a6d0f5",

    minorFill: night ? "#262f40" : "#ffffff",
    minorCase: night ? "#1b2230" : "#d9dad5",
    pathFill: night ? "#2e384b" : "#f8f7f3",
    pathCase: night ? "#1f2736" : "#dcdbd6",
    areaPedestrian: night ? "#202736" : "#eceae4",
    secondaryFill: night ? "#2f394d" : "#ffffff",
    secondaryCase: night ? "#1f2636" : "#ced1cb",
    primaryFill: night ? "#3a4359" : "#fff7df",
    primaryCase: night ? "#242b3c" : "#d7cbb0",
    motorwayFill: night ? "#474d66" : "#ffecc2",
    motorwayCase: night ? "#2a2f42" : "#d7be8f",
    rail: night ? "#3c465c" : "#c1c5cc",

    buildingFill: night ? "#21293a" : "#e6e4df",
    buildingOutline: night ? "#2e384d" : "#d2d0ca",
    building3d: night ? "#262f42" : "#eae8e3",

    boundary: night ? "#3b455c" : "#c4c6cc",
    roadText: night ? "#8d98ad" : "#5c626d",
    pathText: night ? "#778299" : "#787d86",
    placeText: night ? "#adb6c9" : "#4b525e",
    placeStrong: night ? "#d4dbe8" : "#2f3540",
    transitText: night ? "#7fb2e6" : "#2d5f8c",
    waterText: night ? "#6d96c9" : "#4a73a3",
    halo: night ? "rgba(20, 25, 35, 0.92)" : "rgba(255, 255, 255, 0.92)",
    waterHalo: night ? "rgba(18, 42, 71, 0.9)" : "rgba(255, 255, 255, 0.85)",
  };
}

/** The Protomaps colour slots, filled from the palette. Layers it does not cover come from patches. */
function flavor(c: Palette): Flavor {
  return {
    background: c.ground,
    earth: c.ground,
    park_a: c.park,
    park_b: c.park,
    hospital: c.hospital,
    industrial: c.residential,
    school: c.campus,
    wood_a: c.wood,
    wood_b: c.wood,
    pedestrian: c.areaPedestrian,
    scrub_a: c.grass,
    scrub_b: c.grass,
    glacier: c.glacier,
    sand: c.sand,
    beach: c.sand,
    aerodrome: c.aeroway,
    runway: c.minorFill,
    water: c.water,
    zoo: c.park,
    military: c.aeroway,
    tunnel_other_casing: c.pathCase,
    tunnel_minor_casing: c.minorCase,
    tunnel_link_casing: c.primaryCase,
    tunnel_major_casing: c.secondaryCase,
    tunnel_highway_casing: c.motorwayCase,
    tunnel_other: c.pathFill,
    tunnel_minor: c.minorFill,
    tunnel_link: c.primaryFill,
    tunnel_major: c.secondaryFill,
    tunnel_highway: c.motorwayFill,
    pier: c.areaPedestrian,
    buildings: c.buildingFill,
    minor_service_casing: c.minorCase,
    minor_casing: c.minorCase,
    link_casing: c.primaryCase,
    major_casing_late: c.secondaryCase,
    highway_casing_late: c.motorwayCase,
    other: c.pathFill,
    minor_service: c.minorFill,
    minor_a: c.minorFill,
    minor_b: c.minorFill,
    link: c.primaryFill,
    major_casing_early: c.secondaryCase,
    major: c.secondaryFill,
    highway_casing_early: c.motorwayCase,
    highway: c.motorwayFill,
    railway: c.rail,
    boundaries: c.boundary,
    bridges_other_casing: c.pathCase,
    bridges_minor_casing: c.minorCase,
    bridges_link_casing: c.primaryCase,
    bridges_major_casing: c.secondaryCase,
    bridges_highway_casing: c.motorwayCase,
    bridges_other: c.pathFill,
    bridges_minor: c.minorFill,
    bridges_link: c.primaryFill,
    bridges_major: c.secondaryFill,
    bridges_highway: c.motorwayFill,
    roads_label_minor: c.pathText,
    roads_label_minor_halo: c.halo,
    roads_label_major: c.roadText,
    roads_label_major_halo: c.halo,
    ocean_label: c.waterText,
    subplace_label: c.placeText,
    subplace_label_halo: c.halo,
    city_label: c.placeStrong,
    city_label_halo: c.halo,
    state_label: c.placeText,
    state_label_halo: c.halo,
    country_label: c.placeStrong,
    address_label: c.pathText,
    address_label_halo: c.halo,
  };
}

/** Trunk and primary roads are cream, as in Standard. Secondary and tertiary roads are white. */
function byRoadRank(primary: string, other: string): ExpressionSpecification {
  return ["match", ["get", "kind_detail"], ["trunk", "primary"], primary, other];
}

type PaintValue = string | number | boolean | number[] | ExpressionSpecification;
type Paint = Record<string, PaintValue>;

/** Paint that replaces or extends the Protomaps paint of a layer. */
function paintPatches(c: Palette): Record<string, Paint> {
  const majorFill = byRoadRank(c.primaryFill, c.secondaryFill);
  const majorCase = byRoadRank(c.primaryCase, c.secondaryCase);
  return {
    landuse_park: {
      "fill-color": [
        "match",
        ["get", "kind"],
        ["forest", "wood"],
        c.wood,
        ["grass", "grassland", "meadow", "scrub", "village_green", "allotments"],
        c.grass,
        ["pitch", "playground", "track"],
        c.pitch,
        "cemetery",
        c.cemetery,
        ["sand", "beach", "bare_rock"],
        c.sand,
        "glacier",
        c.glacier,
        ["military", "naval_base", "airfield"],
        c.aeroway,
        c.park,
      ],
      "fill-opacity": 0.9,
      "fill-outline-color": c.parkLine,
    },
    water_stream: { "line-color": c.water },
    water_river: { "line-color": c.water },
    roads_major: { "line-color": majorFill },
    roads_bridges_major: { "line-color": majorFill },
    roads_tunnels_major: { "line-color": majorFill },
    roads_major_casing_early: { "line-color": majorCase },
    roads_major_casing_late: { "line-color": majorCase },
    roads_bridges_major_casing: { "line-color": majorCase },
    roads_tunnels_major_casing: { "line-color": majorCase },
    roads_rail: { "line-opacity": 1 },
    buildings: {
      "fill-color": c.buildingFill,
      "fill-outline-color": c.buildingOutline,
      "fill-opacity": 1,
    },
    water_waterway_label: { "text-color": c.waterText, "text-halo-color": c.waterHalo },
    water_label_lakes: { "text-color": c.waterText, "text-halo-color": c.waterHalo },
    roads_labels_minor: { "text-halo-width": 1 },
    roads_labels_major: { "text-halo-width": 1.2 },
    places_subplace: { "text-color": c.placeText },
    places_locality: { "text-color": c.placeStrong },
    places_region: { "text-color": c.placeText },
  };
}

/** Layers Protomaps does not draw: homes, sports grounds, 3D buildings and transit stops. */
function extraLayers(c: Palette, lang: Lang): Record<string, LayerSpecification> {
  return {
    landuse_residential: {
      id: "landuse_residential",
      type: "fill",
      source: SOURCE,
      "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", ["residential", "commercial", "retail"]]],
      paint: { "fill-color": c.residential },
    },
    "buildings-3d": {
      id: "buildings-3d",
      type: "fill-extrusion",
      source: SOURCE,
      "source-layer": "buildings",
      minzoom: 14,
      filter: ["in", ["get", "kind"], ["literal", ["building", "building_part"]]],
      paint: {
        "fill-extrusion-color": c.building3d,
        "fill-extrusion-height": ["coalesce", ["get", "height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
        "fill-extrusion-opacity": c === NIGHT ? 0.9 : 0.88,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    pois_transit: {
      id: "pois_transit",
      type: "symbol",
      source: SOURCE,
      "source-layer": "pois",
      filter: TRANSIT_FILTER,
      layout: {
        "icon-image": ["match", ["get", "kind"], "bus_stop", TRANSIT_ICONS.bus, TRANSIT_ICONS.rail],
        "icon-size": 0.9,
        "text-field": textField(lang),
        "text-font": FONT_REGULAR,
        "text-size": 12,
        "text-anchor": "left",
        "text-offset": [0.9, 0],
        "text-max-width": 9,
        "text-optional": true,
      },
      paint: {
        "text-color": c.transitText,
        "text-halo-color": c.halo,
        "text-halo-width": 1.2,
      },
    },
  };
}

function textField(lang: Lang): ExpressionSpecification {
  return lang === "ko"
    ? ["coalesce", ["get", "name:ko"], ["get", "name"], ["get", "name:en"]]
    : ["coalesce", ["get", "name:en"], ["get", "name"]];
}

function basemapLight(night: boolean): LightSpecification {
  return {
    anchor: "viewport",
    color: night ? "#b8ccff" : "#ffffff",
    intensity: night ? 0.35 : 0.32,
    position: [1.15, 210, 32],
  };
}

/** Each basemap layer for one theme and language, in draw order. */
function basemapLayers(night: boolean, lang: Lang): LayerSpecification[] {
  const c = night ? NIGHT : DAY;
  const patches = paintPatches(c);
  const extra = extraLayers(c, lang);
  const localized = new Set<string>(LOCALIZED_LABEL_LAYERS);
  const byId = new Map<string, LayerSpecification>();
  const order: string[] = [];

  for (const generated of protomapsLayers(SOURCE, flavor(c), { lang: "en" })) {
    if (DROPPED_LAYERS.has(generated.id)) continue;
    // A deep copy, so edits never reach the shared Protomaps definitions. The layers are plain JSON.
    // Hermes (React Native) has no structuredClone.
    // oxlint-disable-next-line unicorn/prefer-structured-clone
    const layer = JSON.parse(JSON.stringify(generated)) as LayerSpecification;
    if (layer.type === "fill" && layer.id === "landuse_school") layer.filter = CAMPUS_FILTER;
    if (layer.type === "fill" && layer.id === "landuse_park") {
      layer.filter = ["in", ["get", "kind"], ["literal", GREEN_KINDS]];
    }
    if (layer.type === "symbol") {
      // Water labels stay upright too: an italic font would be one more glyph download.
      layer.layout = { ...layer.layout, "text-font": FONT_REGULAR };
      if (localized.has(layer.id)) layer.layout["text-field"] = textField(lang);
      if (layer.id === "places_locality") {
        delete layer.layout["icon-image"];
        delete layer.layout["icon-size"];
      }
    }
    const patch = patches[layer.id];
    if (patch && "paint" in layer) layer.paint = { ...layer.paint, ...patch } as typeof layer.paint;
    byId.set(layer.id, layer);
    order.push(layer.id);
  }
  for (const layer of Object.values(extra)) byId.set(layer.id, layer);

  // Ground fills just above the land, 3D buildings under the labels, transit with the labels.
  const rest = order.filter((id) => !GROUND_LAYERS.includes(id));
  rest.splice(rest.indexOf("earth") + 1, 0, ...GROUND_LAYERS);
  const firstLabel = rest.findIndex((id) => byId.get(id)?.type === "symbol");
  rest.splice(firstLabel, 0, "buildings-3d");
  rest.splice(rest.indexOf("places_subplace"), 0, "pois_transit");
  return rest.flatMap((id) => byId.get(id) ?? []);
}

const DAY = basemapPalette(false);
const NIGHT = basemapPalette(true);

/** The parts of a MapLibre GL JS map that the basemap changes in place. */
export interface BasemapTarget {
  setLight(light: LightSpecification): void;
  getLayer(id: string): object | undefined;
  setPaintProperty(id: string, name: string, value: unknown): void;
  setLayoutProperty(id: string, name: string, value: unknown): void;
}

/** The basemap style. `origin` is the site that serves the tiles and fonts, such as https://example.com. */
export function basemapStyle(options: {
  origin: string;
  night: boolean;
  lang: Lang;
  showTransit: boolean;
  show3d: boolean;
}): StyleSpecification {
  const { origin, night, lang, showTransit, show3d } = options;
  const layers = basemapLayers(night, lang);
  for (const layer of layers) {
    if (layer.id === "buildings-3d" && !show3d) layer.layout = { visibility: "none" };
    if (layer.id === "pois_transit" && !showTransit) {
      layer.layout = { ...layer.layout, visibility: "none" };
    }
  }
  return {
    version: 8,
    glyphs: `${origin}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      [SOURCE]: {
        type: "vector",
        tiles: [`${origin}/tiles/{z}/{x}/{y}.mvt`],
        bounds: [...TILE_BOUNDS[0], ...TILE_BOUNDS[1]],
        minzoom: TILE_MINZOOM,
        maxzoom: TILE_MAXZOOM,
        attribution:
          '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    light: basemapLight(night),
    layers,
  };
}

const themedPaint = new Map<boolean, Map<string, Paint>>();

/** Each layer's paint for a theme. The language does not change paint. */
function paintFor(night: boolean): Map<string, Paint> {
  let paints = themedPaint.get(night);
  if (!paints) {
    paints = new Map(
      basemapLayers(night, "en").flatMap((layer) =>
        "paint" in layer && layer.paint ? [[layer.id, layer.paint as Paint]] : [],
      ),
    );
    themedPaint.set(night, paints);
  }
  return paints;
}

export function applyBasemapTheme(map: BasemapTarget, night: boolean): void {
  map.setLight(basemapLight(night));
  for (const [id, paint] of paintFor(night)) {
    if (!map.getLayer(id)) continue;
    for (const [prop, value] of Object.entries(paint)) {
      map.setPaintProperty(id, prop, value);
    }
  }
}

export function applyBasemapLanguage(map: BasemapTarget, lang: Lang): void {
  const field = textField(lang);
  for (const id of LOCALIZED_LABEL_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "text-field", field);
  }
}

export function setBasemapTransit(map: BasemapTarget, visible: boolean): void {
  if (map.getLayer("pois_transit")) {
    map.setLayoutProperty("pois_transit", "visibility", visible ? "visible" : "none");
  }
}

export function setBasemap3d(map: BasemapTarget, visible: boolean): void {
  if (map.getLayer("buildings-3d")) {
    map.setLayoutProperty("buildings-3d", "visibility", visible ? "visible" : "none");
  }
}
