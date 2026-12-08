/* The OpenFreeMap Liberty style, fetched as soon as the page starts. It loads in parallel with
   the map code, and the map then rethemes and uses it inline instead of fetching a second time.
   A failed fetch rejects, so the map shows its load error, and the next call fetches again. */
import type { StyleSpecification } from "maplibre-gl";

const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

let pending: Promise<StyleSpecification> | undefined;

export function openFreeMapStyle(): Promise<StyleSpecification> {
  pending ??= fetch(OPENFREEMAP_STYLE_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`Basemap style: HTTP ${response.status}`);
      return response.json() as Promise<StyleSpecification>;
    })
    .catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
