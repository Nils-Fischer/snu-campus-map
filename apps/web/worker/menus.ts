const CO_OP = "https://snuco.snu.ac.kr/foodmenu/";
const DORM = "https://snudorm.snu.ac.kr/foodmenu/";
const VET = "https://vet.snu.ac.kr/cafe_menu/";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAIN_301_PLACE = "venue:657d00b859e3a7ae";
const PLACE_IDS = new Map([
  ["학생회관식당", "snu_amenity:42"],
  ["자하연식당2층", "snu_amenity:45"],
  ["자하연식당3층", "snu_amenity:589"],
  ["예술계식당", "snu_amenity:52"],
  ["두레미담", "snu_amenity:50"],
  ["동원관식당", "snu_amenity:48"],
  ["기숙사식당", "snu_amenity:44"],
  ["3식당", "snu_amenity:43"],
  ["302동식당", "snu_amenity:46"],
  ["301동식당", MAIN_301_PLACE],
  ["아워홈(901동)", "snu_amenity:62"],
  ["버거운버거", "venue:245538bd3ffd4b66"],
  ["공대간이식당", "snu_amenity:67"],
  ["75-1동4층푸드코트", "snu_amenity:840"],
  ["220동식당", "snu_amenity:66"],
]);
// The dorm page repeats the Co-op's 919 row. We take 919 from the Co-op page only.
const SKIPPED_ROWS = new Set(["생협기숙사(919동)"]);
const CLOSED = /휴무|휴점|미운영|운영\s*없음/;
const COLUMNS = ["title", "breakfast", "lunch", "dinner"];
/** `한글날 휴무`, `공대수시면접으로 인해 휴점합니다`: a closure, unless it has a price. */
const isClosure = (line: string) => CLOSED.test(line) && !/\d\s*원/.test(line);
// Workers let six connections wait for headers at once. Fewer jobs at once keep each
// fetch's timeout for its own request, not for time in the queue.
const PARALLEL_FETCHES = 4;
const FACULTY_301 = /^301동(?:1층)?(?:식당\()?교직원(?:전용)?(?:식당)?\)?$/;
const FACULTY_301_PLACE = "venue:b6b49261c32dde2c";
const VET_PLACE = "snu_amenity:108";
const MEALS = ["breakfast", "lunch", "dinner"] as const;

type Meal = (typeof MEALS)[number];
type Dish = {
  name: string;
  price: number | null;
  noMeat: boolean;
  /** The parts of a buffet or set that has one price. */
  items?: string[];
  /** The counter or dining room, when the cell names one (A코너, 주문식 메뉴, 교직원전용식당). */
  counter?: string;
  /** Only when they differ from the meal's hours. */
  hours?: string;
};
/** Null when the page has nothing for the meal. */
type MealMenu = {
  hours: string | null;
  rushHours: string | null;
  dishes: Dish[];
  notes: string[];
} | null;
// A `<heading>` line in a cell starts a section: a counter (A코너, TAKE-OUT), a buffet with
// one price (<셀프코너> 7,000원), or another dining room (<301동1층 교직원전용식당>).
/** A table cell's text, and its first class (`title`, `breakfast`, `lunch`, `dinner`). */
type Cell = { text: string; kind: string | null };
type Section = {
  name: string | null;
  price: number | null;
  dishes: Dish[];
  openingHours: string[];
  rushHours: string[];
  notes: string[];
};
type Menu = {
  placeId: string;
  date: string;
  meal: Meal;
  data: MealMenu;
  rawText: string;
  sourceNote: string;
};

const DAY = 86_400_000;
export const seoulDate = (time = Date.now()) =>
  new Date(time + 9 * 3_600_000).toISOString().slice(0, 10);

function validMenuDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

const ENTITIES = new Map([
  ["amp", "&"],
  ["apos", "'"],
  ["gt", ">"],
  ["lt", "<"],
  ["nbsp", " "],
  ["quot", '"'],
]);

function readableText(text: string): string {
  return text
    .replaceAll(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (entity, name: string) => {
      if (!name.startsWith("#")) return ENTITIES.get(name.toLowerCase()) ?? entity;
      const code = Number(name.replace(/^#x/i, "0x").replace(/^#/, ""));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replaceAll(String.raw`\'`, "'")
    .replaceAll(/\s+/g, " ")
    .trim();
}

const compact = (text: string) => text.replaceAll(/\s+/g, "");

async function readMenuPage(url: string, headings: string[]) {
  // The time of the request, not of the end of the response: a slow old response must not
  // count as newer than a later run.
  const fetchedAt = new Date().toISOString();
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  const tables: { rows: Cell[][]; closed: boolean }[] = [];
  const notes: string[] = [];
  let cellLines: string[] = [];
  let note = "";
  let pageDate: string | null = null;
  const rewriter = new HTMLRewriter()
    .on("input.datetime", {
      element(input) {
        pageDate = input.getAttribute("value");
      },
    })
    .on("table", {
      element(element) {
        const table = { rows: [], closed: false };
        tables.push(table);
        element.onEndTag(() => {
          table.closed = true;
        });
      },
    })
    .on("table tr", {
      element() {
        tables.at(-1)?.rows.push([]);
      },
    })
    .on("table tr td, table tr th", {
      element(cell) {
        cellLines = [""];
        // A merged cell fills each column it spans, so later meals keep their column.
        const span = Math.min(Math.max(Number(cell.getAttribute("colspan")) || 1, 1), 10);
        const kind = cell.getAttribute("class")?.trim().split(/\s+/)[0] ?? null;
        cell.onEndTag(() => {
          const text = cellLines.map(readableText).join("\n").trim();
          // `<td class="lunch" colspan="2">` covers lunch and dinner.
          const at = kind ? COLUMNS.indexOf(kind) : -1;
          tables
            .at(-1)
            ?.rows.at(-1)
            ?.push(
              ...Array.from({ length: span }, (_, i) => ({
                text,
                kind: i === 0 ? kind : at >= 0 ? (COLUMNS[at + i] ?? null) : null,
              })),
            );
        });
      },
      text(chunk) {
        cellLines[cellLines.length - 1] += chunk.text;
      },
    })
    .on("table tr td br, table tr th br", {
      element() {
        cellLines.push("");
      },
    })
    .on("p, li", {
      element(block) {
        note = "";
        block.onEndTag(() => {
          const line = readableText(note);
          if (line) notes.push(line);
        });
      },
      text(chunk) {
        note += chunk.text;
      },
    });
  await rewriter.transform(response).text();
  const table = tables.find(
    ({ rows: [header] }) =>
      header?.length === headings.length &&
      header.every((heading, i) => compact(heading.text) === headings[i]),
  );
  if (!table) throw new Error("Menu table is missing.");
  // A response cut off mid-table would look like a page that dropped its last rows.
  if (!table.closed) throw new Error("Menu table is incomplete.");
  return { rows: table.rows.slice(1), notes, pageDate, fetchedAt };
}

const newSection = (name: string | null = null, price: number | null = null): Section => ({
  name,
  price,
  dishes: [],
  openingHours: [],
  rushHours: [],
  notes: [],
});
const wonPrice = (text: string) => Number(text.replaceAll(/[,.]/g, ""));
// `8,3000 원` is a typo on the page. Its price is unknown, not 83,000.
// `5.900원` is also a typo, but its meaning is clear.
const validPrice = (text: string) => /^(?:\d{1,3}(?:[,.]\d{3})*|\d+)$/.test(text);
/** `<CHICKEN> 순살 변경 + 1,000원`: an extra charge, not a dish. */
const isSurcharge = (line: string) =>
  /\+\s*\d[\d,]*\s*원$/.test(line) && line.match(/\d[\d,]*\s*원/g)?.length === 1;

function parseDish(line: string): Dish {
  const noMeat = line.includes("(#)");
  const dish = line
    .replaceAll(/\s*\(#\)/g, "")
    .trim()
    // `5,900 / 8,400원`: the first price has no 원.
    .replace(/(\d[\d,]*)\s*\/\s*(\d[\d,]*\s*원)/, "$1원 / $2");
  // The first price is the dish's. What follows stays in the name: a set price
  // (`6,100원 / 8,600원`), another size (`5,500원 / (중) 11,000원`) or a remark
  // (`17,100원 (순살변경 + 1,000원)`).
  const price = /(?:\s*[:：=]\s*|\s+)(\d[\d,.]*)\s*원/.exec(dish);
  if (!price || !validPrice(price[1])) return { name: dish, price: null, noMeat };
  const rest = dish
    .slice(price.index + price[0].length)
    .replace(/^\s*\/\s*/, "")
    .trim();
  const more = !rest ? "" : /^\([^()]*\)$/.test(rest) ? rest : `(${rest})`;
  return {
    name: [dish.slice(0, price.index).trim(), more].filter(Boolean).join(" "),
    price: wonPrice(price[1]),
    noMeat,
  };
}

/** "11:30 ~ 14:00" → "11:30–14:00", the format of the place hours. */
const normalHours = (text: string) =>
  text
    .replaceAll(
      /(\d{1,2})\s*:\s*(\d{2})\s*[~∼～-]\s*(\d{1,2})\s*:\s*(\d{2})/g,
      (_, h1: string, m1: string, h2: string, m2: string) =>
        `${h1.padStart(2, "0")}:${m1}–${h2.padStart(2, "0")}:${m2}`,
    )
    // `09 ~ 20시`
    .replaceAll(
      /(?<![\d:])(\d{1,2})\s*시?\s*[~∼～]\s*(\d{1,2})\s*시(?!\s*:)/g,
      (_, h1: string, h2: string) => `${h1.padStart(2, "0")}:00–${h2.padStart(2, "0")}:00`,
    )
    .replaceAll(
      /(\d{1,2})\s*:\s*(\d{2})(?!\d)/g,
      (_, h: string, m: string) => `${h.padStart(2, "0")}:${m}`,
    )
    .trim();
const RANGE = /\d{2}:\d{2}–\d{2}:\d{2}/g;

/** 301's staff room gives only `교직원이용시간` and `학생 … 이용시간`. Their span is its hours. */
function useHours(notes: string[]): string | null {
  const ranges = notes
    .filter((note) => /이용\s*시간/.test(note))
    .flatMap((note) => normalHours(note).match(RANGE) ?? []);
  return ranges.length ? hoursSpan(ranges) : null;
}

/** The earliest start to the latest end, or null if any range is not plain HH:MM–HH:MM. */
function hoursSpan(ranges: string[]): string | null {
  const parts = ranges.map((range) => /^(\d{2}:\d{2})–(\d{2}:\d{2})$/.exec(range));
  const matches = parts.filter((part) => part !== null);
  if (matches.length < parts.length) return null;
  const starts = matches.map((part) => part[1]).sort();
  const ends = matches.map((part) => part[2]).sort();
  return `${starts[0]}–${ends.at(-1)}`;
}

const BOILERPLATE_NOTE =
  /^(?:\(?\s*break\s*time\s*은\s*없습니다\s*\)?|위\s*메뉴\s*외에도\s*다양한\s*메뉴가\s*준비되어\s*있습니다\.?)$/i;

function normalizeCounter(name: string | null): string | undefined {
  if (!name || compact(name) === "메뉴") return undefined;
  return /^사\s+이\s+드$/.test(name) ? "사이드" : name;
}

function sectionDishes(section: Section): Dish[] {
  const { name, price, dishes } = section;
  // `< 메 뉴 >` only says "menu"; it names no counter.
  const counter = normalizeCounter(name);
  // A heading with a price, or several unpriced lines under one heading, is one buffet or set.
  if (
    name &&
    dishes.every((dish) => dish.price === null) &&
    (price !== null || dishes.length > 1)
  ) {
    const items = dishes.map((dish) => dish.name);
    return [{ name, price, noMeat: false, ...(items.length && { items }) }];
  }
  // Unpriced lines after a priced dish list its parts:
  // `세미양식부페 : 5,000원` then `단호박스프/두부새우젓찌개,오징어볼강정,…`.
  const result: Dish[] = [];
  for (const dish of dishes) {
    const last = result.at(-1);
    // A line with `:` is a dish whose price did not parse, not a list of parts.
    if (
      dish.price === null &&
      last !== undefined &&
      last.price !== null &&
      !/[:：=]/.test(dish.name)
    ) {
      last.items = [
        ...(last.items ?? []),
        ...dish.name
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ];
    } else result.push({ ...dish, ...(counter && { counter }) });
  }
  return result;
}

// Hours belong to the section they follow. When the sections that serve food have different
// hours, the meal gets the whole span and each dish keeps its own.
function toMeal(sections: Section[]): MealMenu {
  const served = sections.filter((s) => s.dishes.length || s.price !== null);
  const sectionHours = new Map<Section, string>();
  const notes: string[] = [];
  for (const section of sections) {
    const text = section.openingHours[0] && normalHours(section.openingHours[0]);
    // `학기중 평일, 주말 09:00–20:00 / 라스트오더 …`: keep the range, move the rest to notes.
    const range = text ? (text.match(RANGE)?.[0] ?? null) : null;
    if (text && text !== range) notes.push(section.name ? `${section.name}: ${text}` : text);
    const serves = served.includes(section);
    const hours = range ?? (serves ? useHours(section.notes) : null);
    if (hours && (serves || !section.name)) sectionHours.set(section, hours);
    else if (hours && text === range) notes.push(`${section.name}: ${hours}`);
    for (const note of section.notes) {
      const cleaned = normalHours(
        note
          .replace(/^※\s*/, "")
          .replace(/^<([^]*)>$/, "$1")
          .replaceAll("성탕절", "성탄절"),
      );
      if (cleaned && !BOILERPLATE_NOTE.test(cleaned)) notes.push(cleaned);
    }
  }
  const distinct = [...new Set(sectionHours.values())];
  const hours = distinct.length > 1 ? hoursSpan(distinct) : (distinct[0] ?? null);
  const dishes: Dish[] = [];
  let previous: Dish[] = [];
  for (const section of served) {
    // `<+세미뷔페>` lists sides that come with the priced dishes above it.
    if (section.name?.startsWith("+") && section.price === null) {
      const mains = previous.filter((dish) => dish.price !== null);
      if (mains.length) {
        const sides = section.dishes.map((dish) => dish.name);
        for (const dish of mains) dish.items = [...(dish.items ?? []), ...sides];
        continue;
      }
    }
    const own = sectionHours.get(section);
    previous = sectionDishes(section).map((dish) =>
      own && own !== hours ? { ...dish, hours: own } : dish,
    );
    dishes.push(...previous);
  }
  const rush = sections.find((s) => s.rushHours.length)?.rushHours[0];
  const rushHours = rush ? normalHours(rush) : null;
  if (!dishes.length && !hours && !notes.length) return null;
  return { hours, rushHours, dishes, notes };
}

const parseCell = (rawText: string): MealMenu => toMeal(parseSections(rawText));

function parseSections(rawText: string): Section[] {
  const sections: Section[] = [];
  let section: Section | undefined;
  const current = () => section ?? (sections.push((section = newSection())), section);
  let inNote = false;
  for (const line of rawText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (inNote) {
      const notes = current().notes;
      notes[notes.length - 1] += ` ${line}`;
      inNote = !line.includes(">");
      continue;
    }
    const hours = /^(?:※\s*)?(운영\s*시간|혼잡\s*시간)\s*[:：]?\s*(.+)$/.exec(line);
    if (hours) {
      const target = current();
      const list = compact(hours[1]) === "운영시간" ? target.openingHours : target.rushHours;
      list.push(hours[2].trim());
      continue;
    }
    // Short `<heading>`s name sections. Long ones are notices, such as
    // `<뷔페 특성상 메뉴의 조기품절 가능성이 있으니 양해 부탁드립니다>`, which can span lines.
    const heading = /^<([^<>]{1,24})>\s*(.*)$/.exec(line);
    if (heading && !/니다$/.test(heading[1])) {
      const rest = heading[2];
      const price = /^[:：]?\s*(\d[\d,]*)\s*원$/.exec(rest);
      sections.push((section = newSection(heading[1].trim(), price ? wonPrice(price[1]) : null)));
      if (isClosure(rest)) section.notes.push(`${heading[1].trim()}: ${rest}`);
      else if (/^[※*]/.test(rest) || isSurcharge(rest)) section.notes.push(rest);
      else if (rest && !price) section.dishes.push(parseDish(rest));
      continue;
    }
    if (
      line.startsWith("※") ||
      // `한글날 휴무`, `공대수시면접으로 인해 휴점합니다`
      isClosure(line) ||
      line.startsWith("*") ||
      line.startsWith("<") ||
      /^\([^()]*\)$/.test(line) ||
      isSurcharge(line) ||
      /^(?:[-–—]+|(?:정기\s*)?휴무(?:일)?|미운영|운영\s*없음)$/.test(line)
    ) {
      current().notes.push(line);
      inNote = line.startsWith("<") && !line.includes(">");
      continue;
    }
    current().dishes.push(parseDish(line));
  }
  return sections;
}

/**
 * `※학생회관식당, 제3식당, …, 자하연식당(총 6개소) 비구성원은 +1,000원` → the note and the
 * row names it covers. A listed name covers rows that start with it (자하연식당 → 2층, 3층).
 */
function memberNotice(notes: string[]) {
  const line = notes.find((note) => /비구성원/.test(note));
  if (!line) return;
  const text = line.replace(/^※\s*/, "");
  const at = text.search(/\(총|비구성원/);
  const names = text
    .slice(0, at)
    .split(",")
    .map((name) => compact(name).replace(/^제(?=\d)/, ""))
    .filter(Boolean);
  const note = text.slice(text.indexOf("비구성원")).trim();
  return { note, covers: (row: string) => names.some((name) => row.startsWith(name)) };
}

/** A page that loaded: the dates it shows, and every meal on it for those dates. */
type Page = { source: string; dates: string[]; fetchedAt: string; menus: Menu[] };

async function dailyMenus(source: string, date: string): Promise<Page> {
  const url = `${source}?date=${date}`;
  const { rows, notes, pageDate, fetchedAt } = await readMenuPage(url, [
    "식당",
    "아침",
    "점심",
    "저녁",
  ]);
  // A page for another day must not replace this day's menus.
  if (pageDate !== date) throw new Error(`Page is for ${pageDate ?? "no date"}, not ${date}.`);
  const surcharge = memberNotice(notes);
  const menus = rows.flatMap((row) => {
    // Cells carry their meal as a class, so a missing cell does not shift the others.
    const byKind = row.every((cell) => cell.kind);
    const label = (row.find((cell) => cell.kind === "title") ?? row[0])?.text;
    if (!label) return [];
    // `*` marks shops that rent space from the Co-op. `제3식당` is `3식당`; the page uses both.
    const name = compact(label)
      .replace(/^\*/, "")
      .replace(/^제(?=\d)/, "")
      .replace(/\((?:\d{2,3}-)?\d{3,4}-\d{4}\)$/, "");
    if (SKIPPED_ROWS.has(name)) return [];
    const placeId = PLACE_IDS.get(name) ?? (FACULTY_301.test(name) ? FACULTY_301_PLACE : undefined);
    if (!placeId) {
      console.warn(`Unknown cafeteria at ${url}: ${label}`);
      return [];
    }
    const extra = surcharge?.covers(name) ? surcharge.note : "";
    return MEALS.flatMap((meal, i): Menu[] => {
      const rawText = (byKind ? row.find((cell) => cell.kind === meal) : row[i + 1])?.text ?? "";
      const sections = parseSections(rawText);
      const menu = (placeId: string, own: Section[]): Menu => {
        const data = toMeal(own);
        if (data && extra) data.notes.push(extra);
        return { placeId, date, meal, data, rawText, sourceNote: extra };
      };
      if (placeId !== MAIN_301_PLACE) return [menu(placeId, sections)];
      // The 301 cell lists the first-floor staff room (<301동1층 교직원전용식당>) too.
      const staff = (section: Section) => /교직원/.test(section.name ?? "");
      return [
        menu(
          placeId,
          sections.filter((section) => !staff(section)),
        ),
        menu(
          FACULTY_301_PLACE,
          // Strip the venue's own name so it does not repeat as a counter header above every dish.
          sections.filter(staff).map((section) => ({ ...section, name: null })),
        ),
      ];
    });
  });
  // A page with no cafeteria we know is broken, not a day without food.
  if (!menus.length) throw new Error("No known cafeteria on the page.");
  return { source, dates: [date], fetchedAt, menus };
}

// Use the closest year so that the last week of December can include January.
function vetDate(label: string, today: string): string | undefined {
  // `11. 19(목)`, `11.19(목요일)`, `11/19`
  const match = /^(\d{1,2})\s*[./]\s*(\d{1,2})(?!\d)/.exec(label);
  if (!match) return;
  const monthDay = match
    .slice(1)
    .map((part) => part.padStart(2, "0"))
    .join("-");
  const year = Number(today.slice(0, 4));
  const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(today));
  return [year - 1, year, year + 1]
    .map((y) => `${y}-${monthDay}`)
    .filter(validMenuDate)
    .sort((a, b) => distance(a) - distance(b))[0];
}

async function vetMenus(today: string): Promise<Page> {
  const { rows, notes, fetchedAt } = await readMenuPage(VET, ["일자", "중식", "석식"]);
  const reservation = notes.findIndex((line) => /^평일\s*저녁.*예약제/.test(line));
  const dinnerNotes = reservation < 0 ? [] : [notes[reservation]];
  for (const line of notes.slice(reservation + 1)) {
    if (reservation < 0 || !/^(식사\s*시간|저녁\s*메뉴|예약\s*시간|예약\s*전화)\s*[:：]/.test(line))
      break;
    dinnerNotes.push(line);
  }
  const menus = rows.flatMap((row): Menu[] => {
    const [label, lunch = "", dinner = ""] = row.map((cell) => cell.text);
    const date = label ? vetDate(label, today) : undefined;
    if (!date) {
      if (label) console.warn(`Unknown Vet menu date: ${label}`);
      return [];
    }
    const weekday = new Date(date).getUTCDay();
    // The reservation notice is for every weekday, but not for a day the cafeteria is closed.
    const closed = CLOSED.test(lunch) || CLOSED.test(dinner);
    return (["lunch", "dinner"] as const).map((meal, i) => {
      const rawText = [lunch, dinner][i];
      const shared = meal === "dinner" && weekday > 0 && weekday < 6 && !closed ? dinnerNotes : [];
      let menu = parseCell(rawText);
      const noteParts: string[] = [];
      for (const line of shared) {
        menu ??= { hours: null, rushHours: null, dishes: [], notes: [] };
        const hours = /^식사\s*시간\s*[:：]\s*(.+)$/.exec(line);
        const dish = /^저녁\s*메뉴\s*[:：]\s*(.+)$/.exec(line);
        if (hours && !menu.hours) menu.hours = normalHours(hours[1]);
        else if (dish && !menu.dishes.length) menu.dishes.push(parseDish(dish[1]));
        else noteParts.push(normalHours(line));
      }
      if (menu && noteParts.length) menu.notes.push(noteParts.join(" · "));
      return { placeId: VET_PLACE, date, meal, data: menu, rawText, sourceNote: shared.join("\n") };
    });
  });
  if (!menus.length) throw new Error("No Vet menu dates on the page.");
  return { source: VET, dates: [...new Set(menus.map((menu) => menu.date))], fetchedAt, menus };
}

/** Like Promise.allSettled, but runs at most `limit` jobs at once. */
export async function settleAll<T>(
  jobs: (() => Promise<T>)[],
  limit: number,
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await jobs[i]() };
      } catch (error) {
        results[i] = { status: "rejected", reason: error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

// Each page that loads replaces what we have for its dates: its meals are written, and meals
// it no longer shows are deleted. A page that fails changes nothing, so its dates keep the
// last good copy.
export async function refreshMenus(db: D1Database, scheduledTime: number): Promise<void> {
  const dates = Array.from({ length: 7 }, (_, i) => seoulDate(scheduledTime + i * DAY));
  const jobs = [
    ...[CO_OP, DORM].flatMap((source) => dates.map((date) => () => dailyMenus(source, date))),
    () => vetMenus(dates[0]),
  ];
  const results = await settleAll(jobs, PARALLEL_FETCHES);
  const pages: Page[] = [];
  const errors: unknown[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") pages.push(result.value);
    else {
      console.warn("Menu page failed", result.reason);
      errors.push(result.reason);
    }
  }
  if (pages.length)
    await db.batch(
      pages.flatMap((page) => [
        db
          .prepare(`
        INSERT INTO menus (place_id, date, meal, source, data_json, raw_text, source_note, fetched_at, changed_at)
        SELECT value ->> 'placeId', value ->> 'date', value ->> 'meal', ?2, value -> 'data',
               value ->> 'rawText', value ->> 'sourceNote', ?3, ?3
        FROM json_each(?1) WHERE true
        ON CONFLICT (date, place_id, meal) DO UPDATE SET
          source = excluded.source,
          data_json = excluded.data_json,
          raw_text = excluded.raw_text,
          source_note = excluded.source_note,
          fetched_at = excluded.fetched_at,
          changed_at = CASE WHEN menus.data_json <> excluded.data_json OR menus.source_note <> excluded.source_note
            THEN excluded.fetched_at ELSE menus.changed_at END
      `)
          .bind(JSON.stringify(page.menus), page.source, page.fetchedAt),
        db
          .prepare(`
        DELETE FROM menus
        WHERE source = ?1 AND date IN (SELECT value FROM json_each(?2)) AND fetched_at < ?3
      `)
          .bind(page.source, JSON.stringify(page.dates), page.fetchedAt),
      ]),
    );
  if (errors.length) throw new AggregateError(errors, "Some menu pages could not be fetched.");
}
