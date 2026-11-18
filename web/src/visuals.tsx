import { Show } from "solid-js";
import type { Place } from "./data";
import { CHECK_PATH, GLYPHS, STAR_PATH, type GlyphKey } from "./icons";

export function Glyph(props: { name: GlyphKey }) {
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true">
      <path fill="currentColor" d={GLYPHS[props.name]} />
    </svg>
  );
}

export function Check() {
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        d={CHECK_PATH}
      />
    </svg>
  );
}

export function Star() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d={STAR_PATH} />
    </svg>
  );
}

export function Close() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

export function Badge(props: { place: Place; visited: boolean }) {
  return (
    <Show
      when={props.place.kind === "building"}
      fallback={
        <span class={["poi", { done: props.visited }]}>
          <Show when={props.visited} fallback={<Glyph name={props.place.glyph} />}>
            <Check />
          </Show>
        </span>
      }
    >
      <span class={["plate", { done: props.visited }]}>
        <Show when={props.visited}>
          <Check />
        </Show>
        {props.place.n}
      </span>
    </Show>
  );
}
