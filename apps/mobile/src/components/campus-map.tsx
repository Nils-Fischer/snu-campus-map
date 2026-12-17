/* The campus map: the website's basemap style over its self-hosted tiles, with every place as a
   dot in its group's colour. A tap on a dot shows the place in a card. */
import { Camera, GeoJSONSource, Layer, Map } from "@maplibre/maplibre-react-native";
import type { LngLatBounds, MapProps } from "@maplibre/maplibre-react-native";
import { basemapStyle } from "@snu-campus-map/campus/basemap";
import {
  CAMPUS_BOUNDS,
  GROUP_BY_KEY,
  PLACE_BY_ID,
  PLACES,
  kindLabel,
  placeName,
} from "@snu-campus-map/campus/data";
import type { Place } from "@snu-campus-map/campus/data";
import { openStatus } from "@snu-campus-map/campus/hours";
import type { Lang } from "@snu-campus-map/campus/i18n";
import { whereLabel } from "@snu-campus-map/campus/places";
import { TILE_BOUNDS, TILE_MINZOOM } from "@snu-campus-map/campus/tiles";
import type { FeatureCollection, Point } from "geojson";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View, useColorScheme } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDeviceLang } from "@/lib/lang";
import { SITE_ORIGIN } from "@/lib/site";

const CAMPUS: LngLatBounds = [...CAMPUS_BOUNDS[0], ...CAMPUS_BOUNDS[1]];
const MAX_BOUNDS: LngLatBounds = [...TILE_BOUNDS[0], ...TILE_BOUNDS[1]];

type PlaceProperties = { id: string; name: string; color: string; building: boolean };

function placeFeatures(lang: Lang): FeatureCollection<Point, PlaceProperties> {
  return {
    type: "FeatureCollection",
    features: PLACES.map((place) => ({
      type: "Feature",
      id: place.id,
      geometry: { type: "Point", coordinates: [place.mapLon, place.mapLat] },
      properties: {
        id: place.id,
        name: placeName(place, lang),
        color: GROUP_BY_KEY[place.group].color,
        building: place.kind === "building",
      },
    })),
  };
}

export function CampusMap() {
  const night = useColorScheme() === "dark";
  const lang = useDeviceLang();
  const [selected, setSelected] = useState<Place | null>(null);
  const mapStyle = useMemo(
    // The shared style is typed with the style spec of MapLibre GL JS (v27). MapLibre React Native
    // pins v26 of the same spec; the style uses nothing that differs between them.
    () =>
      basemapStyle({
        origin: SITE_ORIGIN,
        night,
        lang,
        showTransit: true,
        show3d: false,
      }) as MapProps["mapStyle"],
    [night, lang],
  );
  const features = useMemo(() => placeFeatures(lang), [lang]);

  return (
    <View style={styles.root}>
      <Map
        style={styles.root}
        mapStyle={mapStyle}
        attribution
        logo={false}
        onPress={() => setSelected(null)}
      >
        <Camera
          initialViewState={{
            bounds: CAMPUS,
            padding: { top: 48, right: 24, bottom: 48, left: 24 },
          }}
          minZoom={TILE_MINZOOM}
          maxBounds={MAX_BOUNDS}
        />
        <GeoJSONSource
          id="places"
          data={features}
          onPress={(event) => {
            event.stopPropagation();
            const id: unknown = event.nativeEvent.features[0]?.properties?.id;
            setSelected((typeof id === "string" && PLACE_BY_ID.get(id)) || null);
          }}
        >
          <Layer
            id="place-dots"
            type="circle"
            paint={{
              "circle-color": ["get", "color"],
              "circle-radius": ["case", ["get", "building"], 4, 6],
              "circle-stroke-color": night ? "#1b1d22" : "#ffffff",
              "circle-stroke-width": 2,
            }}
          />
          <Layer
            id="place-labels"
            type="symbol"
            minzoom={16}
            layout={{
              "text-field": ["get", "name"],
              "text-font": ["Noto Sans Regular"],
              "text-size": 12,
              "text-offset": [0, 1.1],
              "text-anchor": "top",
              "text-max-width": 8,
              "text-optional": true,
            }}
            paint={{
              "text-color": night ? "#e8e9ec" : "#2b2d33",
              "text-halo-color": night ? "#1b1d22" : "#ffffff",
              "text-halo-width": 1.2,
            }}
          />
        </GeoJSONSource>
      </Map>
      {selected && (
        <PlaceCard
          key={selected.id}
          place={selected}
          lang={lang}
          night={night}
          onClose={() => setSelected(null)}
        />
      )}
    </View>
  );
}

function PlaceCard({
  place,
  lang,
  night,
  onClose,
}: {
  place: Place;
  lang: Lang;
  night: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  // The time the card opened. Each place gets its own card (see the key above).
  const [now] = useState(() => new Date());
  const status = openStatus(place, now, lang);
  const details = [kindLabel(place, lang), whereLabel(place, lang)].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={lang === "ko" ? "닫기" : "Closes the card"}
      onPress={onClose}
      style={[styles.card, night && styles.cardNight, { bottom: insets.bottom + 16 }]}
    >
      <Text style={[styles.title, night && styles.textNight]}>{placeName(place, lang)}</Text>
      {details !== "" && <Text style={styles.details}>{details}</Text>}
      {status && (
        <Text style={[styles.status, status.tone === "closed" ? styles.closed : styles.open]}>
          {status.text}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  card: {
    position: "absolute",
    left: 16,
    right: 16,
    padding: 16,
    gap: 4,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: "#ffffff",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.15)",
  },
  cardNight: { backgroundColor: "#24262c" },
  title: { fontSize: 17, fontWeight: "600", color: "#1b1d22" },
  textNight: { color: "#f2f3f5" },
  details: { fontSize: 14, color: "#7a7d85" },
  status: { fontSize: 14, fontWeight: "500" },
  open: { color: "#1f8a4c" },
  closed: { color: "#c0392b" },
});
