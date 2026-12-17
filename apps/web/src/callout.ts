/* The selected place, the way Apple Maps shows it: the small map icon grows into a large
   bubble that lifts on a short tail, with a dot at the exact spot. A DOM marker, so it can
   move with a spring; the bold name under the dot stays a map label. */
import { Marker } from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import { GLYPHS } from "@snu-campus-map/campus/icons";
import type { GlyphKey } from "@snu-campus-map/campus/icons";

type CalloutLook = {
  lngLat: [number, number];
  color: string;
  /** Glyph and number colour: white on day colours, dark on the pale night colours. */
  ink: string;
  /** A glyph for spots, or a building number. */
  glyph?: GlyphKey;
  number?: string;
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** A damped spring as a CSS `linear()` easing. Apple describes a spring by its damping
    ratio (1 = no overshoot) and response (seconds per oscillation). */
function spring(damping: number, response: number) {
  const omega = (2 * Math.PI) / response;
  const decay = damping * omega;
  const seconds = Math.min(1, Math.log(1000) / decay);
  const damped = omega * Math.sqrt(1 - damping ** 2);
  const at = (t: number) =>
    1 - Math.exp(-decay * t) * (Math.cos(damped * t) + (decay / damped) * Math.sin(damped * t));
  const steps = 32;
  const points = Array.from({ length: steps + 1 }, (_, i) => at((seconds * i) / steps).toFixed(4));
  return { easing: `linear(${points.join(", ")})`, duration: seconds * 1000 };
}

// A little bounce: the bubble pops out of the icon.
const POP = spring(0.72, 0.32);

// Bubble geometry, in px. The circle has radius 19 around (22, 22); the tail tip is at (22, 48).
// The tip floats GAP px above the spot, just clear of the dot.
const GAP = 5;
const VIEW = { x: -2, y: -2, w: 48, h: 54 };
const TIP = { x: 22 - VIEW.x, y: 48 - VIEW.y };
const BUBBLE = "M22 48Q19.6 43 14.88 39.62A19 19 0 1 1 29.12 39.62Q24.4 43 22 48Z";
// At the start the bubble is icon-sized and centred on the spot, like the icon it replaces.
const START_SCALE = 0.45;
const START = `translateY(${(TIP.y - (22 - VIEW.y)) * START_SCALE + GAP}px) scale(${START_SCALE})`;

function paint(root: HTMLElement, { color, ink }: Pick<CalloutLook, "color" | "ink">) {
  root.style.setProperty("--c", color);
  root.style.setProperty("--ink", ink);
}

function element(look: CalloutLook) {
  const { glyph, number } = look;
  const root = document.createElement("div");
  root.className = "gp-callout";
  paint(root, look);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "gp-callout-bubble");
  svg.setAttribute("viewBox", `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`);
  svg.setAttribute("width", String(VIEW.w));
  svg.setAttribute("height", String(VIEW.h));
  svg.style.left = `${-TIP.x}px`;
  svg.style.top = `${-TIP.y - GAP}px`;
  svg.style.transformOrigin = `${TIP.x}px ${TIP.y}px`;
  const shape = document.createElementNS(ns, "path");
  shape.setAttribute("d", BUBBLE);
  svg.append(shape);
  if (glyph) {
    const icon = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({
      x: 13,
      y: 13,
      width: 18,
      height: 18,
      viewBox: "0 0 15 15",
    }))
      icon.setAttribute(k, String(v));
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", GLYPHS[glyph]);
    icon.append(path);
    svg.append(icon);
  } else if (number) {
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", "22");
    text.setAttribute("y", "22");
    text.setAttribute("font-size", number.length > 3 ? "11" : "14");
    text.textContent = number;
    svg.append(text);
  }
  const dot = document.createElement("div");
  dot.className = "gp-callout-dot";
  root.append(svg, dot);
  return { root, svg, dot };
}

export function createCallout(map: MapLibreMap) {
  let current: {
    marker: Marker;
    root: HTMLElement;
    svg: SVGElement;
    dot: HTMLElement;
  } | null = null;

  function hide() {
    if (!current) return;
    const { marker, svg, dot } = current;
    current = null;
    // Leave the way it came: back into the spot.
    const out = reducedMotion.matches
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { transform: getComputedStyle(svg).transform, opacity: 1 },
          { transform: START, opacity: 0 },
        ];
    dot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
    svg
      .animate(out, { duration: 160, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" })
      .finished.then(
        () => marker.remove(),
        () => marker.remove(),
      );
  }

  function show(look: CalloutLook) {
    hide();
    const { root, svg, dot } = element(look);
    const marker = new Marker({ element: root, anchor: "center" })
      .setLngLat(look.lngLat)
      .addTo(map);
    if (reducedMotion.matches) {
      root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    } else {
      svg.animate(
        [
          { transform: START, opacity: 0.85 },
          { transform: "none", opacity: 1 },
        ],
        POP,
      );
      dot.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], {
        ...POP,
        delay: 90,
        fill: "backwards",
      });
    }
    current = { marker, root, svg, dot };
  }

  /** New colours for the current callout, without the animation (a theme change). */
  function recolor(look: Pick<CalloutLook, "color" | "ink">) {
    if (current) paint(current.root, look);
  }

  return { show, hide, recolor };
}
