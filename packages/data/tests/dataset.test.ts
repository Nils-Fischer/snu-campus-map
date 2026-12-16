import { describe, expect, test } from "vite-plus/test";
import {
  canonicalPlaces,
  canonicalUtilities,
  checkPlaces,
  checkUtilities,
} from "../src/dataset.ts";
import { readDatasetWithPhotos } from "../src/files.ts";

const dataset = readDatasetWithPhotos();

describe("places.json", () => {
  test("has no problems", () => {
    expect(checkPlaces(dataset.places, dataset.photoFiles)).toEqual([]);
  });

  test("is in canonical form (run: vp run data:format)", () => {
    expect(dataset.placesText).toBe(canonicalPlaces(dataset.places));
  });
});

describe("utilities.json", () => {
  test("has no problems", () => {
    expect(checkUtilities(dataset.utilities)).toEqual([]);
  });

  test("is in canonical form (run: vp run data:format)", () => {
    expect(dataset.utilitiesText).toBe(canonicalUtilities(dataset.utilities));
  });
});
