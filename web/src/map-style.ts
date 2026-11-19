/* The Mapbox Standard style, fetched as soon as the page starts. It loads in parallel with
   the map code, and the map then uses it inline instead of fetching it a second time. */
import type { StyleSpecification } from "mapbox-gl";

let pending: Promise<StyleSpecification | null> | undefined;

export function standardStyle(token: string): Promise<StyleSpecification | null> {
  pending ??= fetch(`https://api.mapbox.com/styles/v1/mapbox/standard?access_token=${token}`)
    .then((response) => (response.ok ? (response.json() as Promise<StyleSpecification>) : null))
    .catch(() => null);
  return pending;
}
