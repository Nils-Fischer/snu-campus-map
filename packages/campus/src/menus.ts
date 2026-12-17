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
};
type Meal = {
  hours: string | null;
  rushHours: string | null;
  dishes: Dish[];
  notes: string[];
};
type MenuDay = { date: string } & Record<MealKey, Meal | null>;
type PlaceMenus = { today: string; days: MenuDay[]; en: Record<string, string> };

export const MEALS: MealKey[] = ["breakfast", "lunch", "dinner"];

/** "Lunch" or "중식". */
export const mealLabel = (key: MealKey, lang: Lang): string => MESSAGES[lang][key];

/** The text to show for a Korean menu text: the original in Korean, else its English if known. */
export const menuText = (text: string, en: Record<string, string>, lang: Lang): string =>
  lang === "ko" ? text : (en[text] ?? text);
// When a meal lists no hours, it counts as over at these times.
const MEAL_END: Record<MealKey, number> = { breakfast: 600, lunch: 870, dinner: 1200 };
const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; menus: Promise<PlaceMenus | null> }>();

/** The place's menus, or null when it has none. `origin` is the site that serves the API; empty on the site itself. */
export function fetchMenus(place: string, origin = ""): Promise<PlaceMenus | null> {
  const hit = cache.get(place);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.menus;
  const menus = fetch(`${origin}/api/menus?place=${encodeURIComponent(place)}`)
    .then((response) => (response.ok ? (response.json() as Promise<PlaceMenus>) : null))
    .then((menus) => (menus?.days.length ? menus : null))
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

/** The meal to show first: today, the next one that is not over; on other days, lunch. */
export function firstMeal(day: MenuDay, today: string, now: Date): MealKey | null {
  const listed = MEALS.filter((key) => day[key]);
  if (day.date !== today) return listed.includes("lunch") ? "lunch" : (listed[0] ?? null);
  const time = minutes(seoulClock.format(now));
  const end = (key: MealKey) => {
    const range = /\d{2}:\d{2}$/.exec(day[key]?.hours ?? "");
    return range ? minutes(range[0]) : MEAL_END[key];
  };
  return listed.find((key) => end(key) > time) ?? listed.at(-1) ?? null;
}

/** The meals (Breakfast, Lunch, Dinner) that appear on at least one day. */
export function listedMeals(days: MenuDay[]): MealKey[] {
  return MEALS.filter((key) => days.some((day) => day[key]));
}

/** When every meal across every day lists the same dishes, combine them into one regular menu. */
export function fixedMenu(days: MenuDay[]): Meal | null {
  const meals = days.flatMap((day) =>
    MEALS.map((key) => day[key]).filter((meal): meal is Meal => meal !== null),
  );
  if (meals.length < 2 || !meals[0].dishes.length) return null;
  const first = JSON.stringify(meals[0].dishes);
  if (!meals.every((meal) => JSON.stringify(meal.dishes) === first)) return null;
  const join = (values: (string | null)[]) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].join(", ") || null;
  return {
    hours: join(meals.map((meal) => meal.hours)),
    rushHours: join(meals.map((meal) => meal.rushHours)),
    dishes: meals[0].dishes,
    notes: [...new Set(meals.flatMap((meal) => meal.notes))],
  };
}

/** The meal's dishes in runs that share a counter (A코너, 주문식 메뉴). */
export function counters(meal: Meal): { counter: string | null; dishes: Dish[] }[] {
  const runs: { counter: string | null; dishes: Dish[] }[] = [];
  for (const dish of meal.dishes) {
    const counter = dish.counter ?? null;
    const last = runs.at(-1);
    if (last && last.counter === counter) last.dishes.push(dish);
    else runs.push({ counter, dishes: [dish] });
  }
  return runs;
}

export const won = (price: number, lang: Lang) => MESSAGES[lang].won(price);
