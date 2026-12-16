/* Check the campus dataset, and write it in canonical form.

   The dataset is maintained by hand. Every edit must pass the checks in tests/dataset.test.ts.
   `vp run data:format` writes both files in canonical form. */

export type Json = string | number | boolean | null | Json[] | JsonRecord;
export type JsonRecord = { [key: string]: Json | undefined };

/** Gwanak campus, with a margin. */
const LAT: [number, number] = [37.44, 37.475];
const LON: [number, number] = [126.938, 126.966];

const BUILDING_KEYS = [
  "id",
  "aka",
  "n",
  "parts",
  "ko",
  "en",
  "t",
  "lat",
  "lon",
  "phone",
  "photo",
  "naver",
  "naverSearch",
];
const SPOT_KEYS = [
  "id",
  "aka",
  "n",
  "ko",
  "en",
  "c",
  "f",
  "lat",
  "lon",
  "phone",
  "web",
  "wd",
  "sa",
  "su",
  "vac",
  "note",
  "noteKo",
  "seats",
  "st",
  "photo",
  "pa",
  "pu",
  "naver",
  "naverSearch",
];
const UTILITY_KEYS = ["id", "kind", "n", "ko", "en", "f", "lat", "lon", "wd", "sa", "su"];
const UTILITY_KINDS = new Set([
  "atm",
  "aed",
  "parking",
  "bicycle",
  "mobility",
  "restroom",
  "smoking",
]);
const BUILDING_TYPES = new Set([
  "building",
  "complex",
  "residential_building",
  "storage_building",
  "utility_building",
]);
const CATEGORIES = new Set([
  "cafe",
  "cafeteria",
  "restaurant",
  "study_space",
  "library",
  "lounge",
  "computer_room",
  "convenience_store",
  "bookstore",
  "stationery",
  "gift_shop",
  "sports",
  "optician",
  "florist",
  "art_supply",
  "retail",
  "bank",
  "post_office",
  "pharmacy",
  "health",
  "hospital",
  "copy_shop",
  "service",
  "support_center",
]);
/** Categories that can stand for the same outlet in two sources. */
const FAMILY: Record<string, string> = {
  cafe: "food",
  cafeteria: "food",
  restaurant: "food",
  convenience_store: "shop",
  bookstore: "shop",
  stationery: "shop",
  gift_shop: "shop",
  optician: "shop",
  florist: "shop",
  art_supply: "shop",
  retail: "shop",
};
const STATUSES = new Set([
  "opening_announced",
  "reopening_announced",
  "historical_opening_announcement",
]);
/** Spots with similar names in one building that are separate places. Reviewed by hand. */
const DISTINCT = new Set(
  [
    ["snu_amenity:42", "snu_amenity:588"], // 학생회관식당 1F and B1: separate counters, hours
    ["snu_amenity:45", "snu_amenity:589"], // 자하연식당 2F and 3F
    ["venue:b6b49261c32dde2c", "venue:657d00b859e3a7ae"], // 301동 교수식당 1F and 식당 B1
    ["venue:4cf7f79c9607687b", "venue:1da8d027f7d751b4"], // 71-1 gym rooms 101 and 301
    ["snu_amenity:69", "snu_amenity:70"], // 교수회관 Korean 1F and Western 2F
    ["snu_amenity:823", "snu_amenity:824"], // 공대 신양학술정보관: 1F open 24 hours, 2–4F not
    ["snu_amenity:57", "snu_amenity:58"], // 호암교수회관 restaurants; one booking phone
    ["snu_amenity:101", "snu_amenity:817"], // 900 residence shops; one office phone
  ].map((pair) => pairKey(pair[0], pair[1])),
);

const TIME = String.raw`([01]\d|2[0-3]):[0-5]\d`;
const SPAN = `${TIME}–(${TIME}|24:00)`;
const HOURS = new RegExp(`^(Closed|24 hours|${SPAN}(, ${SPAN})*)$`);
const FLOOR = /^B?\d+(, B?\d+)*$/;
const PHONE = /^0\d{1,2}-\d{3,4}-\d{4}(,\d{4}(\/\d)?)*$/;
const BUILDING_NUMBER = /^[0-9]+(?:-[0-9]+)?[A-Z]?$/;
const NAVER_ID = /^[1-9][0-9]*$/;
const SPOT_TO_BUILDING_M = 400;

function pairKey(a: string, b: string): string {
  return [a, b].sort().join(" ");
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number";
/** A JSON float. Coordinates are never whole numbers. */
const isFloat = (value: unknown): value is number => isNumber(value) && !Number.isInteger(value);
const inside = (value: unknown, [low, high]: [number, number]) =>
  isFloat(value) && low < value && value < high;
const trimmed = (value: unknown): value is string =>
  isString(value) && value !== "" && value === value.trim();
const show = (value: unknown) => (value === undefined ? "None" : JSON.stringify(value));
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** True if each place has numeric coordinates. The bounds check reports the others. */
function located(...places: JsonRecord[]): boolean {
  return places.every((place) => isNumber(place.lat) && isNumber(place.lon));
}

function metres(a: JsonRecord, b: JsonRecord): number {
  const [aLat, aLon, bLat, bLon] = [a.lat, a.lon, b.lat, b.lon] as number[];
  const dy = (aLat - bLat) * 111_320;
  const dx = (aLon - bLon) * 111_320 * Math.cos((aLat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

function nameKey(text: unknown): string {
  let key = (isString(text) ? text : "").normalize("NFKC").toLowerCase();
  key = key
    .replaceAll(/\(.*?\)/g, "")
    .replace(/^the /, "")
    .replaceAll(/[^a-z0-9가-힣]/g, "");
  for (const [from, to] of [
    ["mug", "머그"],
    ["gran", "그랑"],
    ["cafe", "카페"],
    ["coffee", "커피"],
    ["서울대", ""],
  ]) {
    key = key.replaceAll(from, to);
  }
  return key.replace(/점$/, "");
}

function sameName(a: JsonRecord, b: JsonRecord): boolean {
  const keys = (place: JsonRecord) =>
    new Set([nameKey(place.ko), nameKey(place.en)].filter(Boolean));
  const keysA = keys(a);
  const keysB = keys(b);
  if ([...keysA].some((key) => keysB.has(key))) return true;
  // A name inside the other ("머그" in "머그인문대") counts only within one category.
  return (
    a.c === b.c &&
    [...keysA].some((x) =>
      [...keysB].some((y) => Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x))),
    )
  );
}

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = (value: unknown, allowed: Set<string>) => isString(value) && allowed.has(value);

/** Problems with the shape of places.json. Formatting must not run while there are any. */
export function checkPlacesShape(data: unknown): string[] {
  if (!isRecord(data)) return ["places.json must contain an object"];
  const problems: string[] = [];
  const top = Object.keys(data).sort();
  if (top.join() !== "buildings,spots") {
    problems.push(`top level must be buildings and spots, not ${show(top)}`);
  }
  for (const key of ["buildings", "spots"]) {
    const records = data[key];
    if (!Array.isArray(records) || !records.every(isRecord)) {
      problems.push(`${key} must be an array of records`);
    }
  }
  return problems;
}

/** Problems in places.json. `photoFiles` lists the files in apps/web/public/photos. */
export function checkPlaces(data: JsonRecord, photoFiles: Set<string>): string[] {
  const problems: string[] = checkPlacesShape(data);
  if (problems.length > 0) return problems;
  const add = (problem: string) => problems.push(problem);
  const buildings = list(data.buildings) as JsonRecord[];
  const spots = list(data.spots) as JsonRecord[];
  const places = [...buildings, ...spots];

  const ids = new Map<unknown, unknown>();
  for (const [index, place] of places.entries()) {
    if (!trimmed(place.id)) add(`place ${index + 1}: invalid id ${show(place.id)}`);
    if ("aka" in place && !(Array.isArray(place.aka) && place.aka.every(trimmed))) {
      add(`${String(place.id)}: aka must be a list of IDs, not ${show(place.aka)}`);
    }
    for (const id of [place.id, ...list(place.aka)]) {
      if (ids.has(id)) add(`${String(id)}: id used twice (${String(ids.get(id))})`);
      ids.set(id, place.id);
    }
  }

  const numbers = new Map<unknown, JsonRecord>();
  for (const building of buildings) {
    const where = String(building.id);
    for (const key of Object.keys(building)) {
      if (!BUILDING_KEYS.includes(key)) add(`${where}: unknown building field ${show(key)}`);
    }
    if (!building.n || building.id !== `gwanak:${String(building.n)}`)
      add(`${where}: id must be gwanak:<number>`);
    if ("parts" in building && !(Array.isArray(building.parts) && building.parts.every(trimmed))) {
      add(`${where}: parts must be a list of building numbers, not ${show(building.parts)}`);
    }
    for (const n of [building.n, ...list(building.parts)]) {
      const other = numbers.get(n);
      if (other) add(`${where}: building number ${String(n)} also in ${String(other.id)}`);
      numbers.set(n, building);
    }
    if (!oneOf(building.t, BUILDING_TYPES)) add(`${where}: building type ${show(building.t)}`);
  }

  for (const spot of spots) {
    const where = String(spot.id);
    for (const key of Object.keys(spot)) {
      if (!SPOT_KEYS.includes(key)) add(`${where}: unknown spot field ${show(key)}`);
    }
    if (!oneOf(spot.c, CATEGORIES)) add(`${where}: category ${show(spot.c)}`);
    const building = numbers.get(spot.n);
    if (spot.n && !building) {
      add(
        `${where}: building ${String(spot.n)} is not in buildings (add it, or add it to a building's parts)`,
      );
    } else if (building && located(spot, building) && metres(spot, building) > SPOT_TO_BUILDING_M) {
      add(`${where}: ${metres(spot, building).toFixed(0)} m from building ${String(spot.n)}`);
    }
    if (spot.f && !(isString(spot.f) && FLOOR.test(spot.f))) add(`${where}: floor ${show(spot.f)}`);
    for (const key of ["wd", "sa", "su"]) {
      const hours = spot[key];
      if (key in spot && !(isString(hours) && HOURS.test(hours)))
        add(`${where}: ${key} hours ${show(hours)}`);
    }
    if ("vac" in spot && !isRecord(spot.vac)) add(`${where}: vacation hours ${show(spot.vac)}`);
    for (const [key, hours] of Object.entries(isRecord(spot.vac) ? spot.vac : {})) {
      if (!["wd", "sa", "su"].includes(key) || !(isString(hours) && HOURS.test(hours))) {
        add(`${where}: vacation hours ${key}=${show(hours)}`);
      }
    }
    if (spot.st && !oneOf(spot.st, STATUSES)) add(`${where}: status ${show(spot.st)}`);
    for (const key of ["note", "noteKo"]) {
      if (key in spot && !trimmed(spot[key])) add(`${where}: invalid ${key} ${show(spot[key])}`);
    }
    if ("note" in spot !== "noteKo" in spot) {
      add(`${where}: an hours note needs both note (English) and noteKo (Korean)`);
    }
    if ("pa" in spot !== "pu" in spot || ("pa" in spot && !("photo" in spot))) {
      add(`${where}: photo author needs pa, pu and photo`);
    }
  }

  for (const place of places) {
    const where = String(place.id);
    if (!(place.ko || place.en)) add(`${where}: no name`);
    if (!inside(place.lat, LAT))
      add(`${where}: latitude ${String(place.lat)} is outside the campus`);
    if (!inside(place.lon, LON))
      add(`${where}: longitude ${String(place.lon)} is outside the campus`);
    if (place.phone && !(isString(place.phone) && PHONE.test(place.phone)))
      add(`${where}: phone ${show(place.phone)}`);
    if ("naver" in place && !(isString(place.naver) && NAVER_ID.test(place.naver))) {
      add(`${where}: invalid Naver Maps place ID ${show(place.naver)}`);
    }
    if ("naverSearch" in place && !trimmed(place.naverSearch)) {
      add(`${where}: invalid Naver Maps search term ${show(place.naverSearch)}`);
    }
    if (place.photo) {
      for (const width of [480, 768]) {
        const file = `${String(place.photo)}-${width}.webp`;
        if (!photoFiles.has(file)) add(`${where}: no photo file ${file}`);
      }
    }
  }

  const used = new Set(places.map((place) => place.photo).filter(Boolean));
  const photos = new Set(
    [...photoFiles]
      .filter((file) => file.endsWith(".webp"))
      .map((file) => file.slice(0, file.lastIndexOf("-"))),
  );
  for (const name of [...photos].sort()) {
    if (!used.has(name))
      add(`photo ${name} is not used by any place (delete apps/web/public/photos/${name}-*.webp)`);
  }

  // Duplicates: one outlet must be one record.
  // Group by main building, so a wing (500A) is compared with its building (500).
  const byBuilding = new Map<unknown, JsonRecord[]>();
  for (const spot of spots) {
    // A missing building number and null are the same group.
    const main = numbers.get(spot.n)?.n ?? spot.n ?? null;
    byBuilding.set(main, [...(byBuilding.get(main) ?? []), spot]);
  }
  for (const group of byBuilding.values()) {
    for (const [index, a] of group.entries()) {
      for (const b of group.slice(index + 1)) {
        const family = (place: JsonRecord) => FAMILY[String(place.c)] ?? place.c;
        const related = family(a) === family(b);
        const samePhone = a.c === b.c && Boolean(a.phone) && a.phone === b.phone;
        if (
          related &&
          (sameName(a, b) || samePhone) &&
          !DISTINCT.has(pairKey(String(a.id), String(b.id)))
        ) {
          add(
            `${String(a.id)} and ${String(b.id)}: duplicate? (${String(a.ko)} / ${String(b.ko)})`,
          );
        }
      }
    }
  }
  return problems;
}

/** Problems in utilities.json. */
export function checkUtilities(data: unknown): string[] {
  if (!Array.isArray(data)) return ["utilities.json must contain an array"];
  const problems: string[] = [];
  const add = (problem: string) => problems.push(problem);
  const ids = new Set<string>();
  const locations = new Set<string>();
  for (const [index, entry] of (data as unknown[]).entries()) {
    let where = `utilities row ${index + 1}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      add(`${where}: expected a record`);
      continue;
    }
    const utility = entry as JsonRecord;
    const { id, kind, n, f } = utility;
    if (!trimmed(id)) add(`${where}: invalid id ${show(id)}`);
    else if (ids.has(id)) add(`${where}: duplicate id ${id}`);
    else {
      where = id;
      ids.add(id);
    }
    for (const key of Object.keys(utility)) {
      if (!UTILITY_KEYS.includes(key)) add(`${where}: unknown utility field ${show(key)}`);
    }
    if (!isString(kind) || !UTILITY_KINDS.has(kind))
      add(`${where}: unknown utility kind ${show(kind)}`);
    for (const key of ["ko", "en"]) {
      if (!trimmed(utility[key])) add(`${where}: invalid ${key} name ${show(utility[key])}`);
    }
    if (("n" in utility || kind === "restroom") && !(isString(n) && BUILDING_NUMBER.test(n))) {
      add(`${where}: invalid building number ${show(n)}`);
    }
    if (("f" in utility || kind === "restroom") && !(isString(f) && FLOOR.test(f))) {
      add(`${where}: invalid floor ${show(f)}`);
    }
    if (!inside(utility.lat, LAT)) add(`${where}: lat ${show(utility.lat)} is outside the campus`);
    if (!inside(utility.lon, LON)) add(`${where}: lon ${show(utility.lon)} is outside the campus`);
    for (const key of ["wd", "sa", "su"]) {
      const hours = utility[key];
      if (key in utility && (kind !== "atm" || !isString(hours) || !HOURS.test(hours))) {
        add(`${where}: invalid ${key} hours ${show(hours)}`);
      }
    }
    const location =
      kind === "restroom"
        ? [kind, n]
        : ["kind", "ko", "lat", "lon", "f"].map((key) => utility[key]);
    if (location.every((value) => value === undefined || isString(value) || isNumber(value))) {
      const key = JSON.stringify(location);
      if (locations.has(key)) add(`${where}: duplicate utility location`);
      locations.add(key);
    }
  }
  return problems;
}

/** One value as Python's json.dumps writes it: a space after each comma and colon. */
function dump(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(dump).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${dump(item)}`)
      .join(", ")}}`;
  }
  return JSON.stringify(value);
}

function ordered(record: JsonRecord, keys: string[]): JsonRecord {
  const known = keys.filter((key) => key in record);
  const rest = Object.keys(record).filter((key) => !keys.includes(key));
  return Object.fromEntries([...known, ...rest].map((key) => [key, record[key]]));
}

type SortKey = (number | string)[];

function compare(a: SortKey, b: SortKey): number {
  for (const [index, x] of a.entries()) {
    const y = b[index] ?? "";
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** Building number first (500 before 500A before 501), then ID. */
function numberKey(record: JsonRecord): SortKey {
  const match = /^(\d+)(.*)/s.exec(isString(record.n) ? record.n : "");
  return match
    ? [Number(match[1]), match[2] ?? "", String(record.id)]
    : [1e9, "", String(record.id)];
}

function block(
  records: JsonRecord[],
  keys: string[],
  sortKey: (record: JsonRecord) => SortKey = numberKey,
): string {
  const lines = records
    .toSorted((a, b) => compare(sortKey(a), sortKey(b)))
    .map((record) => `  ${dump(ordered(record, keys))}`);
  return `[\n${lines.join(",\n")}\n]`;
}

/** places.json in canonical form: one record per line, in building-number order. */
export function canonicalPlaces(data: JsonRecord): string {
  const buildings = block(list(data.buildings) as JsonRecord[], BUILDING_KEYS);
  const spots = block(list(data.spots) as JsonRecord[], SPOT_KEYS);
  return `{\n"buildings": ${buildings},\n"spots": ${spots}\n}\n`;
}

/** utilities.json in canonical form: one record per line, by kind and building number. */
export function canonicalUtilities(data: JsonRecord[]): string {
  return `${block(data, UTILITY_KEYS, (entry) => [String(entry.kind), ...numberKey(entry)])}\n`;
}
