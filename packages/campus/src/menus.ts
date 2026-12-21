/* Cafeteria menus from /api/menus: the place's days from today on, and English for the
   Korean texts. In English, a text with no English yet shows in Korean. In Korean, the
   original texts show. */

import { MESSAGES } from "./i18n";
import type { Lang } from "./i18n";

type MealKey = "breakfast" | "lunch" | "dinner";
type Dish = {
  name: string;
  price: number | null;
  noMeat: boolean;
  items?: string[];
  counter?: string;
  hours?: string;
  /** Meal slots when a dish on a collapsed regular menu is only served at certain meals. */
  only?: MealKey[];
};
type Meal = {
  hours: string | null;
  rushHours: string | null;
  dishes: Dish[];
  notes: string[];
};
type MenuDay = { date: string } & Record<MealKey, Meal | null>;
type PlaceMenus = { today: string; days: MenuDay[]; en: Record<string, string> };

const MEALS: MealKey[] = ["breakfast", "lunch", "dinner"];

/** "Lunch" or "중식". */
export const mealLabel = (key: MealKey, lang: Lang): string => MESSAGES[lang][key];

/** "Dinner only" or "석식만". */
export const onlyMealsLabel = (keys: readonly MealKey[], lang: Lang): string =>
  MESSAGES[lang].mealOnly(keys.map((key) => mealLabel(key, lang)).join(" · "));

/** The text to show for a Korean menu text: the original in Korean, else its English if known. */
export const menuText = (text: string, en: Record<string, string>, lang: Lang): string =>
  lang === "ko" ? text : (en[text] ?? text);
// When a meal lists no hours, it counts as over at these times.
const MEAL_END: Record<MealKey, number> = { breakfast: 600, lunch: 870, dinner: 1200 };
const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; menus: Promise<PlaceMenus | null> }>();

const BOILERPLATE_NOTE =
  /^(?:\(?\s*break\s*time\s*은\s*없습니다\s*\)?|위\s*메뉴\s*외에도\s*다양한\s*메뉴가\s*준비되어\s*있습니다\.?)$/i;
const REDUNDANT_COUNTER = /^301동(?:1층)?\s*교직원(?:전용)?식당$/;

function cleanMeal(meal: Meal | null): Meal | null {
  if (!meal) return null;
  const dishes = meal.dishes.map((dish) =>
    dish.counter && REDUNDANT_COUNTER.test(dish.counter) ? { ...dish, counter: undefined } : dish,
  );
  const notes = [...new Set(meal.notes.filter((note) => !BOILERPLATE_NOTE.test(note.trim())))];
  if (!dishes.length && !meal.hours && !notes.length) return null;
  return { ...meal, dishes, notes };
}

function cleanMenus(menus: PlaceMenus): PlaceMenus {
  const days = menus.days
    .map((day) => ({
      date: day.date,
      breakfast: cleanMeal(day.breakfast),
      lunch: cleanMeal(day.lunch),
      dinner: cleanMeal(day.dinner),
    }))
    .filter((day) => day.breakfast || day.lunch || day.dinner);
  return { ...menus, days };
}

/** The place's menus, or null when it has none. `origin` is the site that serves the API; empty on the site itself. */
export function fetchMenus(place: string, origin = ""): Promise<PlaceMenus | null> {
  const hit = cache.get(place);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.menus;
  const menus = fetch(`${origin}/api/menus?place=${encodeURIComponent(place)}`)
    .then((response) => (response.ok ? (response.json() as Promise<PlaceMenus>) : null))
    .then((menus) => {
      const cleaned = menus ? cleanMenus(menus) : null;
      return cleaned?.days.length ? cleaned : null;
    })
    .catch(() => null);
  cache.set(place, { at: Date.now(), menus });
  return menus;
}

const DAY_MS = 86_400_000;

/** "Today", "Tomorrow" or "Mon 23"; "오늘", "내일" or "23일 (월)". */
export function dayLabel(date: string, today: string, lang: Lang): string {
  const t = MESSAGES[lang];
  const days = (Date.parse(date) - Date.parse(today)) / DAY_MS;
  if (days === 0) return t.todayDay;
  if (days === 1) return t.tomorrow;
  const day = new Date(date);
  return t.dayOfMonth(t.weekdayNames[day.getUTCDay()], day.getUTCDate());
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const seoulClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The meals (Breakfast, Lunch, Dinner) that actually serve dishes on at least one day.
    Falls back to all non-null meals if every listed day is notice-only (e.g. closures). */
export function listedMeals(days: MenuDay[]): MealKey[] {
  const withDishes = MEALS.filter((key) => days.some((day) => (day[key]?.dishes.length ?? 0) > 0));
  return withDishes.length ? withDishes : MEALS.filter((key) => days.some((day) => day[key]));
}

/** Notes from meal slots that never list dishes (e.g. group-reservation-only dinner), excluding
    notes already shown on the venue's dish-bearing meals. */
export function venueNotes(days: MenuDay[]): string[] {
  const served = new Set(listedMeals(days));
  const servedNotes = new Set<string>();
  const extra: string[] = [];
  for (const day of days) {
    for (const key of served) {
      for (const note of day[key]?.notes ?? []) servedNotes.add(note);
    }
  }
  for (const day of days) {
    for (const key of MEALS) {
      if (served.has(key)) continue;
      for (const note of day[key]?.notes ?? []) {
        if (!servedNotes.has(note) && !extra.includes(note)) extra.push(note);
      }
    }
  }
  return extra;
}

/** True when a day has no dishes in any meal (e.g. a holiday closure). */
export function isClosedDay(day: MenuDay): boolean {
  return MEALS.every((key) => (day[key]?.dishes.length ?? 0) === 0);
}

/** Deduplicated notes for a closed/notice-only day. */
export function closedDayNotes(day: MenuDay): string[] {
  const notes: string[] = [];
  for (const key of MEALS) {
    for (const note of day[key]?.notes ?? []) {
      if (!notes.includes(note)) notes.push(note);
    }
  }
  return notes;
}

/** The meal to show first: today, the next one that is not over; on other days, lunch. */
export function firstMeal(
  day: MenuDay,
  today: string,
  now: Date,
  allowed?: MealKey[],
): MealKey | null {
  const keys = allowed ?? MEALS;
  const listed = keys.filter((key) => day[key]);
  if (day.date !== today) return listed.includes("lunch") ? "lunch" : (listed[0] ?? null);
  const time = minutes(seoulClock.format(now));
  const end = (key: MealKey) => {
    const range = /\d{2}:\d{2}$/.exec(day[key]?.hours ?? "");
    return range ? minutes(range[0]) : MEAL_END[key];
  };
  return listed.find((key) => end(key) > time) ?? listed.at(-1) ?? null;
}

const dishKey = (dish: Dish) =>
  JSON.stringify([dish.name, dish.price, dish.noMeat, dish.items ?? null, dish.counter ?? null]);

const joinMeta = (values: (string | null)[]) =>
  [...new Set(values.filter((value): value is string => Boolean(value)))].join(", ") || null;

/** Collect all dish-bearing meals across days with their meal slot. */
function dishEntries(days: MenuDay[]): { key: MealKey; meal: Meal }[] {
  return days.flatMap((day) =>
    MEALS.flatMap((key) => {
      const meal = day[key];
      return meal?.dishes.length ? [{ key, meal }] : [];
    }),
  );
}

/** When every dish-bearing meal lists the same (or near-identical fixed) catalog, combine them
    into one regular menu. Dishes served only at specific meal slots carry `only`. */
export function fixedMenu(days: MenuDay[]): Meal | null {
  const entries = dishEntries(days);
  if (entries.length < 2) return null;

  const first = JSON.stringify(entries[0].meal.dishes.map(dishKey));
  const exact = entries.every(({ meal }) => JSON.stringify(meal.dishes.map(dishKey)) === first);
  if (exact) {
    return {
      hours: joinMeta(entries.map(({ meal }) => meal.hours)),
      rushHours: joinMeta(entries.map(({ meal }) => meal.rushHours)),
      dishes: entries[0].meal.dishes,
      notes: [...new Set(entries.flatMap(({ meal }) => meal.notes))],
    };
  }

  // Allow near-identical fixed catalogs (e.g. a food court with 1 extra dinner dish) when no
  // meal slot rotates across days and >= 85% of unique dishes (at least 8) are shared.
  const bySlot = new Map<MealKey, string>();
  for (const { key, meal } of entries) {
    const sig = JSON.stringify(meal.dishes.map(dishKey));
    const prev = bySlot.get(key);
    if (prev !== undefined && prev !== sig) return null;
    bySlot.set(key, sig);
  }
  const servedSlots = [...bySlot.keys()];
  const dishSlots = new Map<string, Set<MealKey>>();
  for (const { key, meal } of entries) {
    for (const dish of meal.dishes) {
      const id = dishKey(dish);
      const set = dishSlots.get(id) ?? new Set<MealKey>();
      set.add(key);
      dishSlots.set(id, set);
    }
  }
  const sharedCount = [...dishSlots.values()].filter((s) => s.size === servedSlots.length).length;
  if (sharedCount < 8 || sharedCount / dishSlots.size < 0.85) return null;

  // Order dishes starting from the largest meal so counter grouping stays intact.
  const ordered = [...entries].toSorted((a, b) => b.meal.dishes.length - a.meal.dishes.length);
  const seen = new Set<string>();
  const dishes: Dish[] = [];
  for (const { meal } of ordered) {
    for (const dish of meal.dishes) {
      const id = dishKey(dish);
      if (seen.has(id)) continue;
      seen.add(id);
      const slots = MEALS.filter((k) => dishSlots.get(id)?.has(k));
      dishes.push(slots.length < servedSlots.length ? { ...dish, only: slots } : dish);
    }
  }
  return {
    hours: joinMeta(entries.map(({ meal }) => meal.hours)),
    rushHours: joinMeta(entries.map(({ meal }) => meal.rushHours)),
    dishes,
    notes: [...new Set(entries.flatMap(({ meal }) => meal.notes))],
  };
}

/** For hybrid venues (rotating buffet + unchanging made-to-order section), extract dishes that
    appear identically in every dish-bearing meal so they show once instead of repeating. */
export function standingDishes(days: MenuDay[]): Dish[] {
  const entries = dishEntries(days);
  if (entries.length < 2) return [];
  const counts = new Map<string, number>();
  for (const { meal } of entries) {
    const unique = new Set(meal.dishes.map(dishKey));
    for (const id of unique) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const standing = entries[0].meal.dishes.filter(
    (dish) => counts.get(dishKey(dish)) === entries.length,
  );
  if (standing.length < 2) return [];
  const standingKeys = new Set(standing.map(dishKey));
  // Only split out standing dishes if every dish-bearing meal still has rotating dishes left.
  const allHaveRotating = entries.every(({ meal }) =>
    meal.dishes.some((dish) => !standingKeys.has(dishKey(dish))),
  );
  return allHaveRotating ? standing : [];
}

/** Return a meal with `standing` dishes removed (so they aren't repeated under every day/meal). */
export function withoutStanding(meal: Meal | null, standing: readonly Dish[]): Meal | null {
  if (!meal || !standing.length) return meal;
  const standingKeys = new Set(standing.map(dishKey));
  return { ...meal, dishes: meal.dishes.filter((dish) => !standingKeys.has(dishKey(dish))) };
}

/** The meal's dishes in runs that share a counter (A코너, 주문식 메뉴). When every dish in a
    multi-dish run shares the exact same side items, lift them out once as `sides`. */
export function counters(
  meal: Meal,
): { counter: string | null; dishes: Dish[]; sides: string[] }[] {
  const runs: { counter: string | null; dishes: Dish[] }[] = [];
  for (const dish of meal.dishes) {
    const counter = dish.counter ?? null;
    const last = runs.at(-1);
    if (last && last.counter === counter) last.dishes.push(dish);
    else runs.push({ counter, dishes: [dish] });
  }
  return runs.map((run) => {
    const firstItems = run.dishes[0]?.items;
    const shared =
      run.dishes.length >= 2 &&
      Boolean(firstItems?.length) &&
      run.dishes.every((dish) => JSON.stringify(dish.items) === JSON.stringify(firstItems));
    if (!shared || !firstItems) return { ...run, sides: [] };
    return {
      counter: run.counter,
      dishes: run.dishes.map((dish) => ({ ...dish, items: undefined })),
      sides: firstItems,
    };
  });
}

export const won = (price: number, lang: Lang) => MESSAGES[lang].won(price);
