import type { JsonRecord } from "./dataset.ts";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLACES = new URL("../places.json", import.meta.url);
export const UTILITIES = new URL("../utilities.json", import.meta.url);
export const PHOTOS = fileURLToPath(new URL("../../../apps/web/public/photos/", import.meta.url));

/** Names of the regular files in the photo folder. A symlink counts if it points to a file.
    A missing folder has no files, so the check reports each photo as missing. */
function photoFiles(): Set<string> {
  if (!existsSync(PHOTOS)) return new Set();
  const names = readdirSync(PHOTOS).filter((name) =>
    statSync(join(PHOTOS, name), { throwIfNoEntry: false })?.isFile(),
  );
  return new Set(names);
}

/** The dataset files as text and parsed. */
export function readDataset() {
  const placesText = readFileSync(PLACES, "utf8");
  const utilitiesText = readFileSync(UTILITIES, "utf8");
  return {
    placesText,
    utilitiesText,
    places: JSON.parse(placesText) as JsonRecord,
    utilities: JSON.parse(utilitiesText) as JsonRecord[],
  };
}

/** The dataset and the photo file names, for the checks. */
export function readDatasetWithPhotos() {
  return { ...readDataset(), photoFiles: photoFiles() };
}
