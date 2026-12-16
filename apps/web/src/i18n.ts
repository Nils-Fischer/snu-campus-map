/* English and Korean text for the app. No library: one typed dictionary per language, and
   plain functions where a text has values in it, so each language keeps its own word order.
   The language comes from the `lang` cookie (an explicit choice), else from Accept-Language.
   URLs carry no language. */
import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";

export type Lang = "en" | "ko";
export const LANGS: readonly Lang[] = ["en", "ko"];
const COOKIE = "lang";
const COOKIE_MAX_AGE = 31_536_000;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const en = {
  appName: "SNU Campus Map",
  langSwitchTo: "한국어로 보기",

  // Shell and search
  sheet: "Places",
  search: "Search cafés, buildings, 한글, or #",
  searchLabel: "Search places",
  groups: "Place groups",
  groupCount: (label: string, total: number) => `${label}, ${total}`,
  openNow: "Open now",
  nearest: "Nearest first",
  details: "Place details",
  close: "Close",
  or: "or",
  shortcutsTitle: "Keyboard shortcuts",
  grabCollapsed: "Expand panel",
  grabMedium: "Expand panel to full height",
  grabLarge: "Collapse panel",
  mapError: "The map could not load.",

  // Explore
  secOpen: "Open now",
  secLandmarks: "Landmarks & hubs",
  secSpots: "Around campus",
  seeAll: (n: number) => `See all (${n})`,
  allBuildings: "All buildings",

  // Counts
  countExplore: (open: number, total: number) =>
    open ? `${open} open now · ${total} places` : `${total} places`,
  countAll: (total: number) => `${total} places`,
  countSome: (size: number, total: number) => `${size} of ${total} places`,
  countGroup: (total: number, name: string) => `${total} ${name.toLowerCase()}`,
  countGroupSome: (size: number, total: number, name: string) =>
    `${size} of ${total} ${name.toLowerCase()}`,
  locationBlocked: ". Allow location access to sort by distance.",
  locationFinding: ". Finding your location…",
  emptyOpen: "Nothing here is open right now.",
  emptySearch: "No places match this search. Try the Korean name or the building number.",

  // List rows
  spots: (n: number) => `${n} ${plural(n, "spot", "spots")}`,
  layerShortcuts: "Map layer shortcuts",
  hideLayer: (label: string) => `Hide ${label.toLowerCase()}`,
  showLayerCount: (n: number, label: string) => `Show ${n} ${label.toLowerCase()} on map`,
  hideLayerOnMap: (label: string) => `Hide ${label.toLowerCase()} on map`,
  showLayerOnMap: (label: string) => `Show ${label.toLowerCase()} on map`,

  // Places
  building: "Building",
  buildingN: (n: string) => `Building ${n}`,
  floor: (f: string) => `${f}F`,
  basement: (f: string) => f.toUpperCase(),
  kindBuilding: (kind: string, n: string) => `${kind} ${n}`,
  kindIn: (kind: string, where: string) => `${kind} in ${where.replace(/^Building/, "building")}`,
  seats: (kind: string, n: number) => `${kind} · ${n} seats`,
  checkFirst: (status: string) => `${status}. Check before you go.`,
  storageWarning: "Storage or utility building. Students may not be allowed inside.",
  kakao: "Kakao Map",
  naver: "Naver Map",
  naverSearch: "Search Naver Map",
  website: "Website",
  call: (phone: string) => `Call ${phone}`,
  photoUnavailable: "Photo unavailable",
  photoBy: "Photo:",
  hours: "Hours",
  today: ", today",
  vacationHours: "During vacations",
  facilities: "Building facilities",
  insideBuilding: (n: string) => `Inside building ${n}`,

  // Hours
  weekdays: "Weekdays",
  saturday: "Saturday",
  sunday: "Sun & holidays",
  everyDay: "Every day",
  weekends: "Weekends & holidays",
  closed: "Closed",
  closedNow: "Closed",
  allDay: "24 hours",
  open: "Open",
  open24: "Open 24 hours",
  closesSoon: "Closes soon",
  closesSoonAt: (time: string) => `Closes soon, at ${time}`,
  openUntil: (time: string) => `Open until ${time}`,
  opensAt: (time: string) => `Closed, opens at ${time}`,
  opensMidnight: "Closed, opens at midnight",
  opensTomorrow: (time: string) => `Closed, opens tomorrow at ${time}`,
  closedToday: "Closed today",
  daily: (hours: string) => `Daily ${hours}`,
  weekdayHours: (hours: string) => `Weekdays ${hours}`,
  openBuilding: (n: string) => `Open Building ${n}`,

  // Menus
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  todayDay: "Today",
  tomorrow: "Tomorrow",
  weekdayNames: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  dayOfMonth: (weekday: string, day: number) => `${weekday} ${day}`,
  won: (price: number) => `₩${price.toLocaleString("en-US")}`,
  menu: "Menu",
  regularMenu: "Regular menu",
  day: "Day",
  meal: "Meal",
  vendor: "Vendor",
  busiest: (hours: string) => `Busiest ${hours}`,
  noMeat: "No meat",

  // Map layers
  layers: "Map layers",
  layersActive: (n: number) => `Map layers (${n} active)`,
  layersIdle: "Map layers (ATMs, AEDs, parking, bike racks, accessible restrooms)",
  layersSub: "Campus utilities & infrastructure",
  clear: "Clear",
  units: (n: number) => (n === 1 ? "1 unit" : `${n} units`),
  utilitySpots: (n: number) => `${n} spots`,
  available: "Available",
  nearby: "Nearby",
  atmCount: (n: number) => `${n} ATM`,

  // Keyboard shortcuts
  keys: {
    search: "Search",
    places: "Places",
    groups: "Groups",
    filter: "Filter",
    map: "Map",
    help: "Help",
    focusSearch: "Search",
    focusListSearch: "Focus search from the list",
    findAgain: "Search (again for the browser's find)",
    findNumber: "Find a building by number",
    next: "Next place",
    previous: "Previous place",
    first: "First place",
    last: "Last place",
    open: "Open place",
    nextCafe: "Next café in building",
    previousCafe: "Previous café in building",
    parent: "Open parent building",
    back: "Back to the list",
    undo: "Undo view change",
    escape: "Close, or clear the search",
    nextGroup: "Next group",
    previousGroup: "Previous group",
    openNow: "Open now",
    near: "Nearest first",
    mapFocus: "Move focus to the map and back",
    center: "Center on the place",
    locate: "Show my location",
    shortcuts: "Keyboard shortcuts",
  },

  // Place groups. `one` names a single place of the group.
  group: {
    all: "Explore",
    b: "Buildings",
    cafe: "Cafés",
    food: "Cafeterias",
    eat: "Restaurants",
    study: "Study spots",
    cvs: "Convenience stores",
    shop: "Shops",
    service: "Services",
    sport: "Sports",
  },
  groupOne: {
    b: "Building",
    cafe: "Café",
    food: "Cafeteria",
    eat: "Restaurant",
    study: "Study spot",
    cvs: "Convenience store",
    shop: "Shop",
    service: "Service",
    sport: "Sports facility",
  },
  category: {
    cafe: "Café",
    cafeteria: "Cafeteria",
    restaurant: "Restaurant",
    study_space: "Study space",
    library: "Library",
    lounge: "Lounge",
    computer_room: "Computer room",
    convenience_store: "Convenience store",
    bookstore: "Bookstore",
    stationery: "Stationery",
    gift_shop: "Gift shop",
    optician: "Optical shop",
    florist: "Florist",
    art_supply: "Art supply",
    retail: "Shop",
    bank: "Bank",
    post_office: "Post office",
    pharmacy: "Pharmacy",
    health: "Health center",
    hospital: "Hospital",
    copy_shop: "Copy shop",
    service: "Campus service",
    support_center: "Support center",
    sports: "Sports facility",
  },
  buildingType: {
    residential_building: "Residence",
    storage_building: "Storage",
    utility_building: "Utility",
  },
  status: {
    closure_announced: "Closure announced",
    closure_claim: "Reported closed",
    reopening_announced: "Reopening announced",
    opening_announced: "Newly opened",
    historical_opening_announcement: "Opening notice is old",
  },
  utility: {
    atm: { label: "ATMs", one: "ATM" },
    restroom: { label: "Accessible restrooms", one: "Accessible restroom" },
    aed: { label: "AEDs", one: "AED" },
    parking: { label: "Parking", one: "Parking lot" },
    bicycle: { label: "Bicycle racks", one: "Bicycle rack" },
    mobility: { label: "E-scooter parking", one: "E-scooter parking" },
    smoking: { label: "Smoking areas", one: "Smoking area" },
  },
};

export type Messages = typeof en;

const ko: Messages = {
  appName: "서울대 캠퍼스 지도",
  langSwitchTo: "View in English",

  sheet: "장소",
  search: "카페, 건물, 영문 이름 또는 번호 검색",
  searchLabel: "장소 검색",
  groups: "장소 분류",
  groupCount: (label, total) => `${label}, ${total}곳`,
  openNow: "영업 중",
  nearest: "가까운 순",
  details: "장소 정보",
  close: "닫기",
  or: "또는",
  shortcutsTitle: "키보드 단축키",
  grabCollapsed: "패널 펼치기",
  grabMedium: "패널 전체 화면으로 펼치기",
  grabLarge: "패널 접기",
  mapError: "지도를 불러오지 못했습니다.",

  secOpen: "지금 영업 중",
  secLandmarks: "랜드마크와 주요 건물",
  secSpots: "캠퍼스 곳곳",
  seeAll: (n) => `모두 보기 (${n})`,
  allBuildings: "모든 건물",

  countExplore: (open, total) => (open ? `${open}곳 영업 중 · 전체 ${total}곳` : `전체 ${total}곳`),
  countAll: (total) => `전체 ${total}곳`,
  countSome: (size, total) => `${total}곳 중 ${size}곳`,
  countGroup: (total, name) => `${name} ${total}곳`,
  countGroupSome: (size, total, name) => `${name} ${total}곳 중 ${size}곳`,
  locationBlocked: ". 거리순으로 보려면 위치 접근을 허용하세요.",
  locationFinding: ". 현재 위치를 찾는 중…",
  emptyOpen: "지금 영업 중인 곳이 없습니다.",
  emptySearch: "검색 결과가 없습니다. 영문 이름이나 건물 번호로 검색해 보세요.",

  spots: (n) => `${n}곳`,
  layerShortcuts: "지도 레이어 바로가기",
  hideLayer: (label) => `${label} 숨기기`,
  showLayerCount: (n, label) => `지도에 ${label} ${n}곳 표시`,
  hideLayerOnMap: (label) => `지도에서 ${label} 숨기기`,
  showLayerOnMap: (label) => `지도에 ${label} 표시`,

  building: "건물",
  buildingN: (n) => `${n}동`,
  floor: (f) => `${f}층`,
  basement: (f) => `지하 ${f.slice(1)}층`,
  kindBuilding: (kind, n) => (kind === "건물" ? `${n}동` : `${n}동 · ${kind}`),
  kindIn: (kind, where) => `${where} · ${kind}`,
  seats: (kind, n) => `${kind} · ${n}석`,
  checkFirst: (status) => `${status}. 방문 전에 확인하세요.`,
  storageWarning: "창고 또는 설비 건물입니다. 학생은 출입하지 못할 수 있습니다.",
  kakao: "카카오맵",
  naver: "네이버 지도",
  naverSearch: "네이버 지도에서 검색",
  website: "웹사이트",
  call: (phone) => `전화 걸기: ${phone}`,
  photoUnavailable: "사진을 불러올 수 없음",
  photoBy: "사진:",
  hours: "운영 시간",
  today: ", 오늘",
  vacationHours: "방학 중",
  facilities: "건물 편의시설",
  insideBuilding: (n) => `${n}동 안`,

  weekdays: "평일",
  saturday: "토요일",
  sunday: "일요일·공휴일",
  everyDay: "매일",
  weekends: "주말·공휴일",
  closed: "휴무",
  closedNow: "영업 종료",
  allDay: "24시간",
  open: "영업 중",
  open24: "24시간 영업",
  closesSoon: "곧 마감",
  closesSoonAt: (time) => `곧 마감, ${time}까지`,
  openUntil: (time) => `${time}까지 영업`,
  opensAt: (time) => `영업 종료, ${time}에 영업 시작`,
  opensMidnight: "영업 종료, 자정에 영업 시작",
  opensTomorrow: (time) => `영업 종료, 내일 ${time}에 영업 시작`,
  closedToday: "오늘 휴무",
  daily: (hours) => `매일 ${hours}`,
  weekdayHours: (hours) => `평일 ${hours}`,
  openBuilding: (n) => `${n}동 보기`,

  breakfast: "조식",
  lunch: "중식",
  dinner: "석식",
  todayDay: "오늘",
  tomorrow: "내일",
  weekdayNames: ["일", "월", "화", "수", "목", "금", "토"],
  dayOfMonth: (weekday, day) => `${day}일 (${weekday})`,
  won: (price) => `${price.toLocaleString("ko-KR")}원`,
  menu: "메뉴",
  regularMenu: "상시 메뉴",
  day: "날짜",
  meal: "식사",
  vendor: "매장",
  busiest: (hours) => `혼잡 ${hours}`,
  noMeat: "고기 없음",

  layers: "지도 레이어",
  layersActive: (n) => `지도 레이어 (${n}개 켜짐)`,
  layersIdle: "지도 레이어 (ATM, AED, 주차장, 자전거 거치대, 장애인 화장실)",
  layersSub: "캠퍼스 편의·기반 시설",
  clear: "모두 끄기",
  units: (n) => `${n}대`,
  utilitySpots: (n) => `${n}곳`,
  available: "있음",
  nearby: "근처",
  atmCount: (n) => `ATM ${n}대`,

  keys: {
    search: "검색",
    places: "장소",
    groups: "분류",
    filter: "필터",
    map: "지도",
    help: "도움말",
    focusSearch: "검색",
    focusListSearch: "목록에서 검색창으로 이동",
    findAgain: "검색 (한 번 더 누르면 브라우저 찾기)",
    findNumber: "건물 번호로 찾기",
    next: "다음 장소",
    previous: "이전 장소",
    first: "첫 장소",
    last: "마지막 장소",
    open: "장소 열기",
    nextCafe: "건물 안 다음 카페",
    previousCafe: "건물 안 이전 카페",
    parent: "소속 건물 열기",
    back: "목록으로 돌아가기",
    undo: "보기 변경 되돌리기",
    escape: "닫기 또는 검색어 지우기",
    nextGroup: "다음 분류",
    previousGroup: "이전 분류",
    openNow: "영업 중",
    near: "가까운 순",
    mapFocus: "지도와 목록 사이 포커스 이동",
    center: "장소를 지도 가운데로",
    locate: "내 위치 보기",
    shortcuts: "키보드 단축키",
  },

  group: {
    all: "둘러보기",
    b: "건물",
    cafe: "카페",
    food: "학생식당",
    eat: "음식점",
    study: "공부 공간",
    cvs: "편의점",
    shop: "상점",
    service: "생활 서비스",
    sport: "운동 시설",
  },
  groupOne: {
    b: "건물",
    cafe: "카페",
    food: "학생식당",
    eat: "음식점",
    study: "공부 공간",
    cvs: "편의점",
    shop: "상점",
    service: "생활 서비스",
    sport: "운동 시설",
  },
  category: {
    cafe: "카페",
    cafeteria: "학생식당",
    restaurant: "음식점",
    study_space: "공부 공간",
    library: "도서관",
    lounge: "라운지",
    computer_room: "컴퓨터실",
    convenience_store: "편의점",
    bookstore: "서점",
    stationery: "문구점",
    gift_shop: "기념품점",
    optician: "안경점",
    florist: "꽃집",
    art_supply: "화방",
    retail: "상점",
    bank: "은행",
    post_office: "우체국",
    pharmacy: "약국",
    health: "보건소",
    hospital: "병원",
    copy_shop: "복사실",
    service: "캠퍼스 서비스",
    support_center: "지원 센터",
    sports: "운동 시설",
  },
  buildingType: {
    residential_building: "기숙사·주거",
    storage_building: "창고",
    utility_building: "설비",
  },
  status: {
    closure_announced: "폐점 예정",
    closure_claim: "폐점 제보",
    reopening_announced: "재개점 예정",
    opening_announced: "신규 개점",
    historical_opening_announcement: "오래된 개점 공지",
  },
  utility: {
    atm: { label: "ATM", one: "ATM" },
    restroom: { label: "장애인 화장실", one: "장애인 화장실" },
    aed: { label: "AED", one: "AED" },
    parking: { label: "주차장", one: "주차장" },
    bicycle: { label: "자전거 거치대", one: "자전거 거치대" },
    mobility: { label: "킥보드 주차구역", one: "킥보드 주차구역" },
    smoking: { label: "흡연 구역", one: "흡연 구역" },
  },
};

export const MESSAGES: Record<Lang, Messages> = { en, ko };

const isLang = (value: unknown): value is Lang => value === "en" || value === "ko";

/** The `lang` cookie's value, if it names a language. */
function cookieLang(cookie: string | null | undefined): Lang | undefined {
  const value = /(?:^|;\s*)lang=([^;]*)/.exec(cookie ?? "")?.[1];
  return isLang(value) ? value : undefined;
}

/** Korean for a Korean first choice ("ko", "ko-KR"), else English. */
function acceptLang(header: string | null | undefined): Lang {
  const first = header?.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("ko") ? "ko" : "en";
}

/** The cookie wins: it records the user's own choice. */
export const requestLang = (cookie?: string | null, accept?: string | null): Lang =>
  cookieLang(cookie) ?? acceptLang(accept);

/** In the browser without a server render (the offline shell): the cookie, else the browser's language. */
export const browserLang = (): Lang =>
  cookieLang(document.cookie) ?? acceptLang(navigator.languages?.join(",") || navigator.language);

/** The app's language as a signal. `set` also saves the choice and updates the document. */
export function createLang(initial: Lang, onChange?: (lang: Lang) => void) {
  const [lang, setSignal] = createSignal<Lang>(initial);
  const set = (next: Lang) => {
    if (next === lang()) return;
    setSignal(next);
    document.cookie = `${COOKIE}=${next}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
    document.documentElement.lang = next;
    onChange?.(next);
  };
  return [lang as Accessor<Lang>, set] as const;
}

/** A text from a table by an untyped key (`category`, `buildingType`, `status`). */
export function lookup<T extends Record<string, string>>(
  table: T,
  key: string | undefined,
): string | undefined {
  return key && Object.hasOwn(table, key) ? table[key as keyof T] : undefined;
}
