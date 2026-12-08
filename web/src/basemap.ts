/* Retheme OpenFreeMap's Liberty basemap to match the calm day/night palette of Mapbox Standard.
   Switching theme or language mutates layers in place so no tiles reload. */
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  LightSpecification,
  Map as MapLibreMap,
  StyleSpecification,
} from "maplibre-gl";
import type { Lang } from "./i18n";

// US shield layers never match in Korea and log filter warnings on null ref_length.
const STRIPPED_LAYERS = new Set([
  "natural_earth",
  "poi_r1",
  "poi_r7",
  "poi_r20",
  "highway-shield-us-interstate",
  "road_shield_us",
]);

// OpenMapTiles splits education landuse into several classes; Liberty only fills "school".
const CAMPUS_FILTER: FilterSpecification = [
  "match",
  ["get", "class"],
  ["school", "university", "college", "kindergarten"],
  true,
  false,
];

// Bus stops crowd the campus overview, so they appear only from street zoom. Rail and airports stay.
const TRANSIT_FILTER: FilterSpecification = [
  "step",
  ["zoom"],
  ["match", ["get", "class"], ["airport", "rail"], true, false],
  16.5,
  ["match", ["get", "class"], ["airport", "bus", "rail"], true, false],
];

// Liberty draws these broad areas above parks and grass, so a campus hides its lawns.
// Mapbox Standard draws green cover on top, so they move to just above the background.
const GROUND_LAYERS = new Set([
  "landuse_residential",
  "landuse_cemetery",
  "landuse_hospital",
  "landuse_school",
]);

const LOCALIZED_LABEL_LAYERS = [
  "waterway_line_label",
  "water_name_point_label",
  "water_name_line_label",
  "poi_transit",
  "highway-name-path",
  "highway-name-minor",
  "highway-name-major",
  "airport",
  "label_other",
  "label_village",
  "label_town",
  "label_state",
  "label_city",
  "label_city_capital",
  "label_country_3",
  "label_country_2",
  "label_country_1",
] as const;

type PaintProp = Parameters<MapLibreMap["setPaintProperty"]>[1];
type PaintValue = string | number | boolean;
type PaintMap = Record<string, Partial<Record<PaintProp, PaintValue>>>;

function basemapPaint(night: boolean): PaintMap {
  const ground = night ? "#141923" : "#f3f2ee";
  const residential = night ? "#181e2a" : "#eeede8";
  const campus = night ? "#1b2029" : "#ede5d2";
  const park = night ? "#1a2d28" : "#d7f3c6";
  const parkLine = night ? "#243f36" : "rgba(150, 205, 140, 0.55)";
  const wood = night ? "#172923" : "#bae5ae";
  const grass = night ? "#1b2e26" : "#d7f3c6";
  const pitch = night ? "#1d322a" : "#c8ebb9";
  const track = night ? "#222938" : "#e2dfd7";
  const cemetery = night ? "#1b2826" : "#d7e3cf";
  const hospital = night ? "#281e27" : "#f4e6e8";
  const sand = night ? "#26251f" : "#efe9d2";
  const aeroway = night ? "#1e2432" : "#e5e4e0";
  const water = night ? "#122a47" : "#a6d0f5";

  const minorFill = night ? "#262f40" : "#ffffff";
  const minorCase = night ? "#1b2230" : "#d9dad5";
  const pathFill = night ? "#2e384b" : "#f8f7f3";
  const pathCase = night ? "#1f2736" : "#dcdbd6";
  const areaPedestrian = night ? "#202736" : "#eceae4";
  const secondaryFill = night ? "#2f394d" : "#ffffff";
  const secondaryCase = night ? "#1f2636" : "#ced1cb";
  const primaryFill = night ? "#3a4359" : "#fff7df";
  const primaryCase = night ? "#242b3c" : "#d7cbb0";
  const motorwayFill = night ? "#474d66" : "#ffecc2";
  const motorwayCase = night ? "#2a2f42" : "#d7be8f";
  const rail = night ? "#3c465c" : "#c1c5cc";

  const buildingFill = night ? "#21293a" : "#e6e4df";
  const buildingOutline = night ? "#2e384d" : "#d2d0ca";
  const building3d = night ? "#262f42" : "#eae8e3";

  const boundary = night ? "#3b455c" : "#c4c6cc";
  const roadText = night ? "#8d98ad" : "#5c626d";
  const pathText = night ? "#778299" : "#787d86";
  const placeText = night ? "#adb6c9" : "#4b525e";
  const placeStrong = night ? "#d4dbe8" : "#2f3540";
  const transitText = night ? "#7fb2e6" : "#2d5f8c";
  const waterText = night ? "#6d96c9" : "#4a73a3";
  const halo = night ? "rgba(20, 25, 35, 0.92)" : "rgba(255, 255, 255, 0.92)";
  const waterHalo = night ? "rgba(18, 42, 71, 0.9)" : "rgba(255, 255, 255, 0.85)";

  return {
    background: { "background-color": ground },
    park: {
      "fill-color": park,
      "fill-opacity": night ? 0.85 : 0.9,
      "fill-outline-color": parkLine,
    },
    park_outline: { "line-color": parkLine },
    landuse_residential: { "fill-color": residential },
    landcover_wood: { "fill-color": wood, "fill-opacity": night ? 0.8 : 1 },
    landcover_grass: { "fill-color": grass, "fill-opacity": night ? 0.7 : 0.9 },
    landcover_ice: { "fill-color": night ? "#233040" : "#e5eff0" },
    landcover_wetland: { "fill-color": night ? "#182d33" : "#d2e5dc", "fill-opacity": 0.65 },
    landuse_pitch: { "fill-color": pitch },
    landuse_track: { "fill-color": track },
    landuse_cemetery: { "fill-color": cemetery },
    landuse_hospital: { "fill-color": hospital },
    landuse_school: { "fill-color": campus },
    landcover_sand: { "fill-color": sand },
    aeroway_fill: { "fill-color": aeroway },
    aeroway_runway: { "line-color": minorFill },
    aeroway_taxiway: { "line-color": minorFill },

    water: { "fill-color": water },
    waterway_tunnel: { "line-color": water },
    waterway_river: { "line-color": water },
    waterway_other: { "line-color": water },

    road_area_pattern: { "fill-color": areaPedestrian },

    tunnel_motorway_link_casing: { "line-color": motorwayCase },
    tunnel_service_track_casing: { "line-color": minorCase },
    tunnel_link_casing: { "line-color": primaryCase },
    tunnel_street_casing: { "line-color": minorCase },
    tunnel_secondary_tertiary_casing: { "line-color": secondaryCase },
    tunnel_trunk_primary_casing: { "line-color": primaryCase },
    tunnel_motorway_casing: { "line-color": motorwayCase },
    tunnel_path_pedestrian: { "line-color": pathFill },
    tunnel_motorway_link: { "line-color": motorwayFill },
    tunnel_service_track: { "line-color": minorFill },
    tunnel_link: { "line-color": primaryFill },
    tunnel_minor: { "line-color": minorFill },
    tunnel_secondary_tertiary: { "line-color": secondaryFill },
    tunnel_trunk_primary: { "line-color": primaryFill },
    tunnel_motorway: { "line-color": motorwayFill },
    tunnel_major_rail: { "line-color": rail },
    tunnel_major_rail_hatching: { "line-color": rail },
    tunnel_transit_rail: { "line-color": rail },
    tunnel_transit_rail_hatching: { "line-color": rail },

    road_motorway_link_casing: { "line-color": motorwayCase },
    road_service_track_casing: { "line-color": minorCase },
    road_link_casing: { "line-color": primaryCase },
    road_minor_casing: { "line-color": minorCase },
    road_secondary_tertiary_casing: { "line-color": secondaryCase },
    road_trunk_primary_casing: { "line-color": primaryCase },
    road_motorway_casing: { "line-color": motorwayCase },
    road_path_pedestrian: { "line-color": pathFill },
    road_motorway_link: { "line-color": motorwayFill },
    road_service_track: { "line-color": minorFill },
    road_link: { "line-color": primaryFill },
    road_minor: { "line-color": minorFill },
    road_secondary_tertiary: { "line-color": secondaryFill },
    road_trunk_primary: { "line-color": primaryFill },
    road_motorway: { "line-color": motorwayFill },
    road_major_rail: { "line-color": rail },
    road_major_rail_hatching: { "line-color": rail },
    road_transit_rail: { "line-color": rail },
    road_transit_rail_hatching: { "line-color": rail },

    bridge_motorway_link_casing: { "line-color": motorwayCase },
    bridge_service_track_casing: { "line-color": minorCase },
    bridge_link_casing: { "line-color": primaryCase },
    bridge_street_casing: { "line-color": minorCase },
    bridge_path_pedestrian_casing: { "line-color": pathCase },
    bridge_secondary_tertiary_casing: { "line-color": secondaryCase },
    bridge_trunk_primary_casing: { "line-color": primaryCase },
    bridge_motorway_casing: { "line-color": motorwayCase },
    bridge_path_pedestrian: { "line-color": pathFill },
    bridge_motorway_link: { "line-color": motorwayFill },
    bridge_service_track: { "line-color": minorFill },
    bridge_link: { "line-color": primaryFill },
    bridge_street: { "line-color": minorFill },
    bridge_secondary_tertiary: { "line-color": secondaryFill },
    bridge_trunk_primary: { "line-color": primaryFill },
    bridge_motorway: { "line-color": motorwayFill },
    bridge_major_rail: { "line-color": rail },
    bridge_major_rail_hatching: { "line-color": rail },
    bridge_transit_rail: { "line-color": rail },
    bridge_transit_rail_hatching: { "line-color": rail },

    building: { "fill-color": buildingFill, "fill-outline-color": buildingOutline },
    "building-3d": {
      "fill-extrusion-color": building3d,
      "fill-extrusion-opacity": night ? 0.9 : 0.88,
      "fill-extrusion-vertical-gradient": true,
    },

    boundary_3: { "line-color": boundary },
    boundary_2: { "line-color": boundary },
    boundary_disputed: { "line-color": boundary },

    waterway_line_label: { "text-color": waterText, "text-halo-color": waterHalo },
    water_name_point_label: { "text-color": waterText, "text-halo-color": waterHalo },
    water_name_line_label: { "text-color": waterText, "text-halo-color": waterHalo },
    poi_transit: { "text-color": transitText, "text-halo-color": halo, "text-halo-width": 1.2 },
    "highway-name-path": { "text-color": pathText, "text-halo-color": halo, "text-halo-width": 1 },
    "highway-name-minor": {
      "text-color": roadText,
      "text-halo-color": halo,
      "text-halo-width": 1.2,
    },
    "highway-name-major": {
      "text-color": roadText,
      "text-halo-color": halo,
      "text-halo-width": 1.2,
    },
    airport: { "text-color": placeText, "text-halo-color": halo },
    label_other: { "text-color": placeText, "text-halo-color": halo },
    label_village: { "text-color": placeStrong, "text-halo-color": halo },
    label_town: { "text-color": placeStrong, "text-halo-color": halo },
    label_state: { "text-color": placeText, "text-halo-color": halo },
    label_city: { "text-color": placeStrong, "text-halo-color": halo },
    label_city_capital: { "text-color": placeStrong, "text-halo-color": halo },
    label_country_3: { "text-color": placeStrong, "text-halo-color": halo },
    label_country_2: { "text-color": placeStrong, "text-halo-color": halo },
    label_country_1: { "text-color": placeStrong, "text-halo-color": halo },
  };
}

function basemapLight(night: boolean): LightSpecification {
  return {
    anchor: "viewport",
    color: night ? "#b8ccff" : "#ffffff",
    intensity: night ? 0.35 : 0.32,
    position: [1.15, 210, 32],
  };
}

function basemapTextField(lang: Lang): ExpressionSpecification {
  return lang === "ko"
    ? ["coalesce", ["get", "name:ko"], ["get", "name"], ["get", "name:latin"]]
    : ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];
}

export function prepareBasemapStyle(
  raw: StyleSpecification,
  options: { night: boolean; lang: Lang; showTransit: boolean; show3d: boolean },
): StyleSpecification {
  const { night, lang, showTransit, show3d } = options;
  const paints = basemapPaint(night);
  const labelField = basemapTextField(lang);
  const localized = new Set<string>(LOCALIZED_LABEL_LAYERS);

  const sources = { ...raw.sources };
  delete sources.ne2_shaded;

  const layers: LayerSpecification[] = [];
  for (const rawLayer of raw.layers) {
    if (STRIPPED_LAYERS.has(rawLayer.id)) continue;
    const layer = structuredClone(rawLayer);
    const id = layer.id;

    // Keep 2D building footprints visible at campus zoom while 3D extrusions are deferred.
    if (id === "building") delete layer.maxzoom;
    if (layer.type === "fill" && id === "landuse_school") layer.filter = CAMPUS_FILTER;
    if (layer.type === "symbol" && id === "highway-shield-non-us" && layer.filter) {
      // Roads without a ref have a null ref_length, which makes "<=" log a warning per tile.
      layer.filter = JSON.parse(
        JSON.stringify(layer.filter).replaceAll(
          '["get","ref_length"]',
          '["coalesce",["get","ref_length"],99]',
        ),
      ) as FilterSpecification;
    }
    if (layer.type === "symbol" && id === "poi_transit") {
      layer.filter = TRANSIT_FILTER;
      // Standard sets transit labels upright, not in Liberty's italic.
      layer.layout = { ...layer.layout, "text-font": ["Noto Sans Regular"] };
    }

    const overrides = paints[id];
    if (overrides) {
      if (layer.type === "fill" && (id === "road_area_pattern" || id === "landcover_wetland")) {
        const { "fill-pattern": _pattern, ...rest } = layer.paint ?? {};
        layer.paint = { ...rest, ...overrides } as typeof layer.paint;
      } else {
        layer.paint = { ...layer.paint, ...overrides } as typeof layer.paint;
      }
    }

    if (layer.type === "symbol" && localized.has(id)) {
      layer.layout = { ...layer.layout, "text-field": labelField };
    }

    if (id === "building-3d") {
      layer.layout = { ...layer.layout, visibility: show3d ? "visible" : "none" };
    }

    if (id === "poi_transit") {
      layer.layout = { ...layer.layout, visibility: showTransit ? "visible" : "none" };
    }

    layers.push(layer);
  }

  const ground = layers.filter((layer) => GROUND_LAYERS.has(layer.id));
  const rest = layers.filter((layer) => !GROUND_LAYERS.has(layer.id));
  const background = rest.findIndex((layer) => layer.type === "background") + 1;
  rest.splice(background, 0, ...ground);

  return {
    ...raw,
    sources,
    light: basemapLight(night),
    layers: rest,
  };
}

export function applyBasemapTheme(map: MapLibreMap, night: boolean): void {
  const paints = basemapPaint(night);
  map.setLight(basemapLight(night));
  for (const [id, props] of Object.entries(paints)) {
    if (!map.getLayer(id)) continue;
    for (const [prop, value] of Object.entries(props) as Array<[PaintProp, PaintValue]>) {
      map.setPaintProperty(id, prop, value);
    }
  }
}

export function applyBasemapLanguage(map: MapLibreMap, lang: Lang): void {
  const field = basemapTextField(lang);
  for (const id of LOCALIZED_LABEL_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "text-field", field);
  }
}

export function setBasemapTransit(map: MapLibreMap, visible: boolean): void {
  if (map.getLayer("poi_transit")) {
    map.setLayoutProperty("poi_transit", "visibility", visible ? "visible" : "none");
  }
}

export function setBasemap3d(map: MapLibreMap, visible: boolean): void {
  if (map.getLayer("building-3d")) {
    map.setLayoutProperty("building-3d", "visibility", visible ? "visible" : "none");
  }
}
