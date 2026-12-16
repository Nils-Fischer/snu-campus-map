/* Write places.json and utilities.json in canonical form. */
import { writeFileSync } from "node:fs";
import {
  canonicalPlaces,
  canonicalUtilities,
  checkPlacesShape,
  checkUtilities,
} from "../src/dataset.ts";
import { PLACES, UTILITIES, readDataset } from "../src/files.ts";

const { places, utilities } = readDataset();
// Refuse to write while a collection is malformed: the canonical form would drop records.
const problems = [...checkPlacesShape(places), ...checkUtilities(utilities)];
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
const placesText = canonicalPlaces(places);
const utilitiesText = canonicalUtilities(utilities);
writeFileSync(PLACES, placesText);
writeFileSync(UTILITIES, utilitiesText);
console.log("Wrote places.json and utilities.json in canonical form.");
