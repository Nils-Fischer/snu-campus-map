import type { RouterHistory } from "@tanstack/solid-router";
import { createClientOnlyFn } from "@tanstack/solid-start";
import {
  createComponent,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  flush,
  onSettled,
  untrack,
} from "solid-js";
import { createApp } from "@reactivescript/runtime";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import createCampusView from "./CampusView.rx";
import { CampusViewContext } from "./campus-view-state";
import type { GroupProgress, PlacePhotos } from "./campus-view-state";
import {
  FILTERS,
  exploreSections,
  groupProgress,
  metresFrom,
  openStateMap,
  visiblePlaces,
} from "./checklist";
import type { ExploreSectionAction, Filter, Position } from "./checklist";
import { PLACE_BY_ID, VIEWS, parentBuilding, spotsInBuilding } from "./data";
import type { ViewKey } from "./data";
import { MESSAGES, createLang } from "./i18n";
import type { Lang } from "./i18n";
import { bindKeys, holdKeys, shortcutHelp } from "./keys";
import type { ShortcutTable } from "./keys";
import type { CampusMap } from "./map";
import { PhotoStore } from "./photos";
import { Sheet } from "./sheet";
import type { Detent } from "./sheet";
import { MarkStore } from "./store";
import type { Account, Mark, SyncState } from "./store";
import { MAP_DATA_PREFETCH } from "./map-prefetch";
import { placeTitle, readHref, viewHref } from "./url";
import { matchingUtilityLayers } from "./utilities";
import type { UtilityKind } from "./utilities";

const GRABBER_LABEL = {
  collapsed: "grabCollapsed",
  medium: "grabMedium",
  large: "grabLarge",
} as const satisfies Record<Detent, keyof typeof MESSAGES.en>;
const EMPTY_PHOTOS: PlacePhotos = { list: [], busy: 0, error: "" };
// The parts (`data-vt`) a list row shares with the place view.
const ROW_PARTS = new Set(["title", "ko", "kind", "open"]);
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
/** An element the view always renders. */
function required<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = $<T>(selector);
  if (!element) throw new Error(`The view has no ${selector}.`);
  return element;
}
const makeBrowserStores = createClientOnlyFn(() => ({
  marks: new MarkStore(),
  photos: new PhotoStore(),
}));
// The map worker, the campus tiles and the Latin label fonts. MapLibre asks for them only after
// the map code runs; fetching them now puts them in the HTTP cache in the same burst.
const MAP_PREFETCH = [workerUrl, ...MAP_DATA_PREFETCH];
// Start the map code and its data downloads before the app mounts.
let prefetched = false;
const loadMap = createClientOnlyFn(() => {
  if (!prefetched) {
    prefetched = true;
    // A failed prefetch only means MapLibre fetches the file again later.
    for (const url of MAP_PREFETCH) void fetch(url).catch(() => {});
  }
  return import("./map");
});
// A failure here shows later, when the app awaits loadMap() again.
const warmMap = () => loadMap().catch(() => {});
if (!import.meta.env.SSR) void warmMap();
const APPLE = !import.meta.env.SSR && /\b(Macintosh|iPhone|iPad|iPod)\b/.test(navigator.userAgent);
const loadFont = createClientOnlyFn(
  () => import("pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"),
);

export function CampusApp(props: {
  initial: { view: ReturnType<typeof readHref>; now: number; lang?: Lang };
  history: RouterHistory;
}) {
  const { view: initial, now: initialTime, lang: initialLang } = untrack(() => props.initial);
  const [lang, setLang] = createLang(initialLang ?? "en", (next) => {
    document.title = placeTitle(selected(), next);
    campus?.setLanguage(next);
  });
  const t = () => MESSAGES[lang()];
  const [group, setGroup] = createSignal<ViewKey>(initial.group ?? "all");
  const [filter, setFilter] = createSignal<Filter>(initial.filter ?? "all");
  const [openOnly, setOpenOnly] = createSignal(Boolean(initial.openOnly));
  const [query, setQuery] = createSignal(initial.query ?? "");
  const [selected, setSelected] = createSignal<string | null>(initial.place);
  const [cursor, setCursor] = createSignal<string | null>(initial.place);
  const [near, setNear] = createSignal(false);
  const [position, setPosition] = createSignal<Position | null>(null);
  const [blocked, setBlocked] = createSignal(false);
  const [now, setNow] = createSignal(new Date(initialTime));
  const [detent, setDetent] = createSignal<Detent>("collapsed");
  const [account, setAccount] = createSignal<Account | null>(null);
  const [sync, setSync] = createSignal<SyncState>("local");
  const [profileOpen, setProfileOpen] = createSignal(false);
  const [layersOpen, setLayersOpen] = createSignal(false);
  const [activeLayers, setActiveLayers] = createSignal<ReadonlySet<UtilityKind>>(new Set());
  const [accountBusy, setAccountBusy] = createSignal(false);
  const [accountError, setAccountError] = createSignal<"" | "signIn" | "signOut">("");
  const [photoVersion, setPhotoVersion] = createSignal(0);
  // False while the server renders and the page hydrates. Parts that fetch on open wait for it.
  const [client, setClient] = createSignal(false);
  const [draftNote, setDraftNote] = createSignal<string>();
  const [shortcuts, setShortcuts] = createSignal<ShortcutTable>([]);
  const [mapError, setMapError] = createSignal<"" | "load">("");
  const [marks, setMarks] = createStore<Record<string, Mark | undefined>>({});

  const place = () => PLACE_BY_ID.get(selected() ?? "");
  const here = () => (near() ? position() : null);
  const openState = createMemo(() => openStateMap(now()));
  const openFilterActive = () => openOnly() && group() !== "b";
  const isFiltered = () => Boolean(query().trim()) || filter() !== "all" || openFilterActive();
  const found = createMemo(() =>
    visiblePlaces(group(), filter(), query().trim().toLowerCase(), marks, openOnly(), openState()),
  );
  const places = createMemo(() => {
    const available = found();
    const point = here();
    if (!point) return available;
    return available
      .map((place) => ({ place, metres: metresFrom(point, place) }))
      .toSorted((a, b) => a.metres - b.metres)
      .map(({ place }) => place);
  });
  const sections = createMemo(() =>
    group() === "all" && !isFiltered() && !near()
      ? exploreSections(found(), marks, openState(), lang())
      : null,
  );
  /** Ordered places currently rendered in the list, used for keyboard stepping. */
  const listedPlaces = createMemo(() => {
    const cur = sections();
    return cur ? cur.flatMap((section) => section.places) : places();
  });
  const shownPlaces = createMemo(() => new Set(found().map((p) => p.id)));
  const matchingLayers = createMemo(() => matchingUtilityLayers(query()));
  const stats = VIEWS.map((v) => [v.key, createMemo(() => groupProgress(v.key, marks))] as const);
  const progress = createMemo(
    () => Object.fromEntries(stats.map(([key, stat]) => [key, stat()])) as GroupProgress,
  );
  const count = () => {
    const text = t();
    const currentGroup = group();
    const { total, visited } = progress()[currentGroup];
    let line: string;
    if (currentGroup === "all") {
      if (sections()) {
        let openCount = 0;
        for (const state of openState().values()) if (state === 1) openCount++;
        line = text.countExplore(openCount, visited, total);
      } else {
        const size = places().length;
        line = size === total ? text.countAll(total, total - visited) : text.countSome(size, total);
      }
    } else {
      const name = text.group[currentGroup];
      const size = places().length;
      line =
        size === total
          ? text.countGroup(total, name, total - visited)
          : text.countGroupSome(size, total, name);
    }
    if (!near() || here()) return line;
    return line + (blocked() ? text.locationBlocked : text.locationFinding);
  };
  const emptyMessage = () => {
    const text = t();
    if (!query().trim()) {
      if (openFilterActive()) return text.emptyOpen;
      if (filter() === "fav") return text.emptyFav;
      if (filter() === "done") return text.emptyDone;
      if (filter() === "todo") return group() === "all" ? text.emptyTodoAll : text.emptyTodoGroup;
    }
    return text.emptySearch;
  };

  let mapElement!: HTMLDivElement;
  let sheetElement!: HTMLElement;
  let browseScroll!: HTMLDivElement;
  let detail!: HTMLElement;
  let search!: HTMLInputElement;
  let groups!: HTMLDivElement;
  let help!: HTMLDialogElement;
  let store: MarkStore | undefined;
  let photos: PhotoStore | undefined;
  let sheet: Sheet | undefined;
  let campus: CampusMap | undefined;
  let pendingFlight = initial.place;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let noteFor: string | null = null;
  let noteValue = "";
  let savingNote: { id: string; note: string | undefined } | undefined;
  let scrollBeforeDetail = 0;
  let detentBeforeDetail: Detent | undefined;
  let openedFromMap = false;
  let frame = 0;
  let searchFrame = 0;
  let searchHasHistory = false;
  let releaseKeys: (() => void) | undefined;
  let releaseLayersKeys: (() => void) | undefined;
  const changedMapIds = new Set<string>();
  let previousShown = new Set<string>();
  const getRow = (id: string) => $(`#list .row[data-id="${CSS.escape(id)}"]`);
  // Set by the browser's own animation of a back or forward swipe (Safari).
  let swiped = false;
  let named: HTMLElement[] = [];
  // The browser runs the update of a view transition one frame later. Until then the state is
  // old, so each action first runs a waiting update (settle). Then fast keys (j j j) each step
  // from the place before, and the URL stays in step.
  let waiting: (() => void) | null = null;

  function settle() {
    const run = waiting;
    waiting = null;
    run?.();
  }

  /** The actions, each after `settle`. */
  function settled<T extends object>(actions: T): T {
    return Object.fromEntries(
      Object.entries(actions).map(([key, action]) => [
        key,
        (...args: unknown[]) => {
          settle();
          return (action as (...args: unknown[]) => unknown)(...args);
        },
      ]),
    ) as T;
  }

  /** Give an element a view transition name until the transition ends. */
  function nameFor(list: HTMLElement[], element: HTMLElement | null, name: string, group?: string) {
    if (!element) return;
    element.style.viewTransitionName = name;
    if (group) element.style.setProperty("view-transition-class", group);
    list.push(element);
  }

  /** True if all of the element shows on screen, not cut by a scroll edge or by the bottom of
      the window (the phone sheet goes below it). A named element draws outside its scroll
      area during the transition. */
  function inView(element: Element) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    const clip = (element.closest("[data-sheet-scroll]") ?? sheetElement).getBoundingClientRect();
    return (
      box.top >= Math.max(clip.top, 0) - 1 &&
      box.bottom <= Math.min(clip.bottom, innerHeight) + 1 &&
      box.left >= clip.left - 1 &&
      box.right <= clip.right + 1
    );
  }

  /** Name the parts (`data-vt`) of a list row or the place view, so each part moves to the
      part with the same key. Returns the keys it named. */
  function nameParts(list: HTMLElement[], scope: Element | null, keys?: Set<string>) {
    const found = new Set<string>();
    for (const element of scope?.querySelectorAll<HTMLElement>("[data-vt]") ?? []) {
      const key = element.dataset.vt ?? "";
      if ((keys && !keys.has(key)) || found.has(key) || !inView(element)) continue;
      nameFor(list, element, `vt-${key}`, "vt-part");
      found.add(key);
    }
    return found;
  }

  /** Run a change of view as a view transition. The types pick the CSS in style.css:
      "open" and "close" go between the list and a place, "place" goes from place to place,
      "browse" moves the filter fill and cross-fades the list. With `parts`, the parts of the
      old view move to the same parts of the new view: all of them from place to place, else
      only the parts that the list row also shows. With `nextGroup`, the fill of the group pill
      slides to the new pill ("slide") if both pills are fully in view; else the pill row
      scrolls in the update, and a fill drawn outside the row would show over the sheet.
      The promise resolves when the transition ends, or at once without one. */
  function transition(
    type: "open" | "close" | "place" | "browse",
    update: () => void,
    parts?: { from: () => Element | null; to: () => Element | null },
    nextGroup?: ViewKey,
  ): Promise<void> {
    settle();
    if (
      swiped ||
      !document.startViewTransition ||
      document.hidden ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !CSS.supports("selector(:active-view-transition-type(a))")
    ) {
      update();
      return Promise.resolve();
    }
    const clear = (list: HTMLElement[]) => {
      for (const element of list) {
        element.style.viewTransitionName = "";
        element.style.removeProperty("view-transition-class");
      }
    };
    clear(named);
    const mine: HTMLElement[] = [];
    named = mine;
    const rowParts = type === "place" ? undefined : ROW_PARTS;
    const before = parts ? nameParts(mine, parts.from(), rowParts) : new Set<string>();
    const old = [...mine];
    const slide =
      type === "browse" &&
      nextGroup !== undefined &&
      nextGroup !== group() &&
      pillInView(group()) &&
      pillInView(nextGroup);
    // Name the labels a fill can pass under, so they draw above it (style.css).
    if (type === "browse")
      for (const chip of document.querySelectorAll<HTMLElement>(".chip"))
        nameFor(
          mine,
          chip.querySelector(".chip-t"),
          chip.style.getPropertyValue("--vtn"),
          "vt-label",
        );
    if (slide)
      for (const pill of groups.querySelectorAll<HTMLElement>(".grp"))
        if (pillInView(pill.dataset.g as ViewKey))
          nameFor(
            mine,
            pill.querySelector(".grp-in"),
            pill.style.getPropertyValue("--vtn"),
            "vt-label",
          );
    const done = () => {
      if (named !== mine) return;
      clear(mine);
      named = [];
    };
    const run = () => {
      update();
      if (!parts) return;
      clear(old);
      // Between the list and a place, the other parts of the place come and go with it.
      nameParts(mine, parts.to(), type === "place" ? undefined : before);
    };
    waiting = run;
    const finished = document.startViewTransition({
      types: slide ? [type, "slide"] : [type],
      update() {
        // Not if an action ran it already.
        if (waiting !== run) return;
        waiting = null;
        run();
      },
    }).finished;
    void finished.then(done, done);
    return finished.catch(() => {});
  }

  /** The parts of a list row and of the place view, from the row of place `from` to the place view. */
  const rowToPlace = (from: string) => ({ from: () => getRow(from), to: () => detail });
  const placeToRow = (to: string) => ({ from: () => detail, to: () => getRow(to) });
  const placeToPlace = { from: () => detail, to: () => detail };

  function queueMapUpdate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const shown = shownPlaces();
      if (shown !== previousShown) {
        for (const id of previousShown) if (!shown.has(id)) changedMapIds.add(id);
        for (const id of shown) if (!previousShown.has(id)) changedMapIds.add(id);
        previousShown = shown;
      }
      const row = cursor();
      const active = selected() ?? (row && shown.has(row) ? row : null);
      campus?.update(group(), shown, active, {
        filtered: isFiltered(),
        openState: openState(),
        changedIds: [...changedMapIds],
      });
      changedMapIds.clear();
    });
  }

  createEffect(
    () => [group(), shownPlaces(), selected(), cursor(), isFiltered(), openState()],
    queueMapUpdate,
  );
  createEffect(activeLayers, (layers) => {
    campus?.setUtilities(layers);
  });

  function mapPadding() {
    if (sheet?.isMobile) {
      return {
        top: 0,
        right: 0,
        left: 0,
        bottom: Math.min(sheet.visibleAt(), sheet.visibleAt("medium")),
      };
    }
    return { top: 0, right: 0, bottom: 0, left: sheetElement.getBoundingClientRect().right };
  }

  function center(id: string) {
    if (campus) campus.flyTo(id, mapPadding());
    else pendingFlight = id;
  }

  function pillInView(key: ViewKey) {
    const pill = groups.querySelector(`.grp[data-g="${key}"]`);
    if (!pill) return false;
    const box = pill.getBoundingClientRect();
    const strip = groups.getBoundingClientRect();
    // The row fades out at its edges; revealGroup keeps a pill 16px from them.
    return box.width > 0 && box.left >= strip.left + 15 && box.right <= strip.right - 15;
  }

  function revealGroup(smooth = true) {
    const pill = groups.querySelector<HTMLElement>(`.grp[data-g="${group()}"]`);
    if (!pill || pillInView(group())) return;
    const left = pill.offsetLeft - 16;
    const right = pill.offsetLeft + pill.offsetWidth + 16 - groups.clientWidth;
    const target = Math.min(Math.max(groups.scrollLeft, right), left);
    if (target === groups.scrollLeft) return;
    const motion = smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    groups.scrollTo({ left: target, behavior: motion ? "smooth" : "auto" });
  }

  function savePreferences() {
    try {
      localStorage.setItem("gp-ui", JSON.stringify({ v: 2, group: group(), filter: filter() }));
    } catch {
      // The current view still works without local storage.
    }
  }

  function restorePreferences() {
    if (initial.place || initial.group || initial.filter || initial.query || initial.openOnly)
      return;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem("gp-ui") ?? "{}");
      if (typeof saved !== "object" || saved === null) return;
      const { v, group, filter } = saved as { v?: unknown; group?: unknown; filter?: unknown };
      const view = VIEWS.find(({ key }) => key === group);
      if (v === 2 && view) setGroup(view.key);
      const known = FILTERS.find((key) => key === filter);
      if (known) setFilter(known);
    } catch {
      // Keep the view from the URL.
    }
  }

  function writeUrl(mode: "push" | "replace") {
    const history = props.history;
    const href = viewHref({
      place: selected(),
      group: group(),
      filter: filter(),
      openOnly: openFilterActive(),
      query: query().trim(),
    });
    if (href === history.location.href) return false;
    const state = history.location.state;
    if (mode === "push") {
      const previousPlace = readHref(history.location.href).place;
      const detailDepth = selected()
        ? previousPlace
          ? state.gwanakDetailDepth && state.gwanakDetailDepth + 1
          : 1
        : undefined;
      history.push(href, {
        gwanakUndo: true,
        gwanakDetailDepth: detailDepth,
        gwanakFromMap: selected() && openedFromMap ? true : undefined,
      });
    } else {
      history.replace(href, {
        ...state,
        gwanakDetailDepth: selected() ? state.gwanakDetailDepth : undefined,
        gwanakFromMap: selected() ? openedFromMap || state.gwanakFromMap || undefined : undefined,
      });
    }
    return true;
  }

  function updateGroup(next: ViewKey) {
    if (next !== group()) {
      setGroup(next);
      setCursor(null);
    }
  }

  function browse(
    next: { group?: ViewKey; filter?: Filter; query?: string; openOnly?: boolean } = {},
    animate = true,
    after?: () => void,
  ) {
    settle();
    const nextGroup = next.group ?? group();
    const nextFilter = next.filter ?? filter();
    const nextQuery = next.query ?? query();
    const nextOpenOnly = nextGroup === "b" ? false : (next.openOnly ?? openOnly());
    const from = selected();
    const listChanged =
      nextGroup !== group() || nextFilter !== filter() || nextOpenOnly !== openOnly();
    if (!from && !listChanged && nextQuery === query()) return;
    const update = () => {
      finishSearch();
      updateGroup(nextGroup);
      setFilter(nextFilter);
      setQuery(nextQuery);
      setOpenOnly(nextOpenOnly);
      if (listChanged) setCursor(null);
      select(null);
      flush();
      if (listChanged) browseScroll.scrollTop = 0;
      savePreferences();
      revealGroup();
      writeUrl("push");
      after?.();
    };
    if (!animate) update();
    else if (from) void transition("close", update, placeToRow(from));
    else void transition("browse", update, undefined, nextGroup);
  }

  function toggleOpenOnly() {
    browse({ openOnly: !openOnly() });
  }

  function runSectionAction(action: ExploreSectionAction) {
    if (action.kind === "open") {
      browse({ openOnly: true }, true, () => {
        $(".open-btn")?.focus({ preventScroll: true });
      });
    } else {
      browse({ group: action.group }, true, () => {
        groups
          .querySelector<HTMLElement>(`.grp[data-g="${action.group}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  }

  function commitSearch() {
    searchFrame = 0;
    if (!selected() && writeUrl(searchHasHistory ? "replace" : "push")) searchHasHistory = true;
  }

  function finishSearch() {
    if (searchFrame) {
      cancelAnimationFrame(searchFrame);
      flush();
      commitSearch();
    }
    searchHasHistory = false;
  }

  function changeQuery(text: string) {
    setQuery(text);
    if (!searchFrame) searchFrame = requestAnimationFrame(commitSearch);
  }

  function flushNote() {
    if (!noteFor) return;
    clearTimeout(noteTimer);
    const id = noteFor;
    const value = noteValue;
    noteFor = null;
    const note = value.trim() ? value : undefined;
    if (note === store?.get(id).note) {
      if (selected() === id) setDraftNote(undefined);
      return;
    }
    savingNote = { id, note };
    store?.update(id, { note: value });
  }

  function editNote(text: string) {
    noteFor = selected();
    noteValue = text;
    setDraftNote(text);
    clearTimeout(noteTimer);
    noteTimer = setTimeout(flushNote, 700);
  }

  function select(id: string | null, options: { fly?: boolean; scroll?: boolean } = {}) {
    const previous = selected();
    if (previous !== id) {
      const restoreFocus =
        detail.contains(document.activeElement) || document.activeElement === document.body;
      flushNote();
      setDraftNote(undefined);
      if (id && !previous) {
        scrollBeforeDetail = browseScroll.scrollTop;
        detentBeforeDetail = sheet?.detent;
      }
      setSelected(id);
      if (id) setCursor(id);
      flush();
      sheet?.layout();
      document.title = placeTitle(id, lang());
      if (id) {
        if (sheet?.detent === "collapsed") sheet.snap("medium");
        $("#dtitle")?.focus({ preventScroll: true });
      } else {
        browseScroll.scrollTop = scrollBeforeDetail;
        if (detentBeforeDetail) sheet?.snap(detentBeforeDetail);
        detentBeforeDetail = undefined;
        const fromMap = openedFromMap;
        openedFromMap = false;
        if (restoreFocus && previous) {
          const row = getRow(previous)?.querySelector<HTMLElement>(".main");
          if (row) row.focus({ preventScroll: true });
          else if (fromMap && campus) campus.focus();
          else search.focus({ preventScroll: true });
        }
      }
    }
    if (id && options.fly) center(id);
    else pendingFlight = null;
    if (id && options.scroll) getRow(id)?.scrollIntoView({ block: "nearest" });
  }

  function openPlace(id: string, options: { fly?: boolean; scroll?: boolean; fromMap?: boolean }) {
    settle();
    if (id === selected()) {
      select(id, options);
      return;
    }
    const target = PLACE_BY_ID.get(id);
    if (!target) return;
    if (!selected()) openedFromMap = Boolean(options.fromMap);
    void transition(
      selected() ? "place" : "open",
      () => {
        finishSearch();
        if (group() !== "all") updateGroup(target.group);
        select(id, options);
        savePreferences();
        revealGroup(false);
        writeUrl("push");
      },
      selected() ? placeToPlace : rowToPlace(id),
    );
  }

  function closePlace() {
    settle();
    const from = selected();
    if (!from) return;
    const depth = props.history.location.state.gwanakDetailDepth;
    if (depth) props.history.go(-depth);
    else
      void transition(
        "close",
        () => {
          select(null);
          writeUrl("replace");
        },
        placeToRow(from),
      );
  }

  function undo() {
    settle();
    finishSearch();
    const history = props.history;
    if (history.location.state.gwanakUndo && history.canGoBack()) history.back();
    else closePlace();
  }

  function visit(id: string) {
    const visited = !store?.get(id).v;
    store?.update(id, visited ? { v: true, vAt: new Date().toISOString() } : { v: false });
  }

  function favourite(id: string) {
    store?.update(id, { s: !store.get(id).s });
  }

  function moveCursor(id: string | null) {
    if (cursor() === id) return;
    setCursor(id);
    if (id && !selected()) campus?.reveal(id, mapPadding());
  }

  function focusRow(id: string, edge?: "start" | "end") {
    const row = getRow(id);
    if (!row) return;
    if (sheet?.isMobile) {
      if (edge && sheet.detent !== "large") sheet.snap("large");
      else if (sheet.detent === "collapsed") sheet.snap("medium");
    }
    row.querySelector<HTMLElement>(".main")?.focus({ preventScroll: true });
    if (edge) browseScroll.scrollTop = edge === "start" ? 0 : browseScroll.scrollHeight;
    else row.scrollIntoView({ block: "nearest" });
  }

  function setLocation(lat: number, lon: number) {
    setPosition({ lat, lon });
    setBlocked(false);
  }

  function toggleNear() {
    const useLocation = !near();
    setNear(useLocation);
    if (!useLocation || position()) return;
    setBlocked(false);
    if (campus?.locateMe()) return;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => setLocation(coords.latitude, coords.longitude),
        () => setBlocked(true),
        { timeout: 10_000 },
      );
    } else setBlocked(true);
  }

  function toggleLayer(kind: UtilityKind) {
    setActiveLayers((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  function clearLayers() {
    setActiveLayers(new Set<UtilityKind>());
  }

  function layersToggle(event: ToggleEvent) {
    const open = event.newState === "open";
    setLayersOpen(open);
    if (open) {
      releaseLayersKeys ??= holdKeys("layers");
      return;
    }
    releaseLayersKeys?.();
    releaseLayersKeys = undefined;
    const active = document.activeElement;
    if (
      !active ||
      active === document.body ||
      (event.currentTarget as HTMLElement)?.contains(active)
    ) {
      $("#layers-btn")?.focus({ preventScroll: true });
    }
  }

  function profileToggle(event: ToggleEvent) {
    const open = event.newState === "open";
    setProfileOpen(open);
    if (open) {
      releaseKeys ??= holdKeys("account");
      return;
    }
    releaseKeys?.();
    releaseKeys = undefined;
    setAccountError("");
    const active = document.activeElement;
    if (
      !active ||
      active === document.body ||
      (event.currentTarget as HTMLElement)?.contains(active)
    ) {
      $("#profile")?.focus({ preventScroll: true });
    }
  }

  async function signIn() {
    setAccountBusy(true);
    setAccountError("");
    flushNote();
    try {
      await store?.signIn();
    } catch {
      setAccountBusy(false);
      setAccountError("signIn");
    }
  }

  async function signOut() {
    if (store?.unsaved && !confirm(t().signOutConfirm)) return;
    setAccountBusy(true);
    flushNote();
    try {
      await store?.signOut();
      location.reload();
    } catch {
      setAccountError("signOut");
      setAccountBusy(false);
    }
  }

  const current = () => selected() ?? cursor();
  const placePhotos = createMemo((): PlacePhotos => {
    photoVersion();
    const id = selected();
    if (!photos || !id) return EMPTY_PHOTOS;
    const error = photos.errors.get(id);
    return {
      list: photos.forPlace(id).slice(),
      busy: photos.uploading.get(id) ?? 0,
      error: !error
        ? ""
        : error.kind === "delete"
          ? t().photoDeleteFailed
          : t().photoUploadFailed(error.count),
    };
  });

  onSettled(() => {
    mapElement = required<HTMLDivElement>("#map");
    sheetElement = required("#sheet");
    browseScroll = required<HTMLDivElement>("#browse-scroll");
    detail = required("#detail");
    search = required<HTMLInputElement>("#q");
    groups = required<HTMLDivElement>("#groups");
    help = required<HTMLDialogElement>("#keys");
    const events = new AbortController();
    const { signal } = events;
    const { marks: markStore, photos: photoStore } = makeBrowserStores();
    setClient(true);
    store = markStore;
    photos = photoStore;
    let photosFor: string | undefined;
    function updateAccount() {
      setAccount(markStore.account);
      setSync(markStore.state);
      const user = markStore.account?.id;
      // Load photos with the marks, not after them. A stale account gets 401 and tries again later.
      if (!user || user === photosFor) return;
      photosFor = user;
      void photoStore.load().catch(() => {
        photosFor = undefined;
      });
    }
    const stopStatus = markStore.onStatus(updateAccount);
    const stopPhotos = photoStore.onChange(() => setPhotoVersion((value) => value + 1));
    updateAccount();

    const subscription = markStore.marks.subscribeChanges(
      (changes) => {
        const focused =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const focusedId = focused?.closest<HTMLElement>("#list .row")?.dataset.id;
        const focusedControl = focused?.closest<HTMLElement>(".star, .chk, .main");
        const focusedSelector = focusedControl?.classList.contains("star")
          ? ".star"
          : focusedControl?.classList.contains("chk")
            ? ".chk"
            : ".main";
        const index = focusedId ? listedPlaces().findIndex((p) => p.id === focusedId) : -1;
        setMarks((draft) => {
          for (const { type, value, previousValue } of changes) {
            const { id, v, vAt, s, note } = value;
            if (type === "delete") delete draft[id];
            else draft[id] = { v, vAt, s, note };
            if (
              PLACE_BY_ID.has(id) &&
              (type === "delete"
                ? Boolean(v || s)
                : v !== previousValue?.v || s !== previousValue?.s)
            )
              changedMapIds.add(id);
          }
        });
        if (!noteFor && savingNote) {
          const { id, note } = savingNote;
          const change = changes.find(({ value }) => value.id === id);
          if (change && (change.type === "delete" ? undefined : change.value.note) === note) {
            savingNote = undefined;
            if (selected() === id) setDraftNote(undefined);
          }
        }
        queueMapUpdate();
        if (focusedId)
          requestAnimationFrame(() => {
            if (signal.aborted || document.activeElement !== document.body) return;
            const visible = listedPlaces();
            if (focused?.isConnected) {
              focused.focus({ preventScroll: true });
              return;
            }
            const moved = getRow(focusedId);
            if (moved) {
              const target =
                moved.querySelector<HTMLElement>(focusedSelector) ??
                moved.querySelector<HTMLElement>(".main");
              target?.focus({ preventScroll: true });
              moved.scrollIntoView({ block: "nearest" });
              return;
            }
            if (index >= 0 && visible.length)
              focusRow(visible[Math.min(index, visible.length - 1)].id);
          });
      },
      { includeInitialState: true },
    );

    restorePreferences();
    const bottomSheet = (sheet = new Sheet(sheetElement, {
      onMove: (visible) =>
        document.documentElement.style.setProperty("--sheet-visible", `${Math.round(visible)}px`),
      onDetent: setDetent,
    }));
    if (initial.place) {
      detentBeforeDetail = bottomSheet.detent;
      bottomSheet.snap("medium");
      $("#dtitle")?.focus({ preventScroll: true });
    }
    queueMicrotask(() => {
      if (signal.aborted) return;
      flush();
      revealGroup(false);
      writeUrl("replace");
    });

    groups.addEventListener(
      "wheel",
      (event) => {
        if (event.deltaX || !event.deltaY || event.ctrlKey) return;
        const max = groups.scrollWidth - groups.clientWidth;
        if (
          (event.deltaY > 0 && groups.scrollLeft < max - 1) ||
          (event.deltaY < 0 && groups.scrollLeft > 0)
        ) {
          event.preventDefault();
          groups.scrollLeft += event.deltaY;
        }
      },
      { passive: false, signal },
    );
    mapElement.addEventListener(
      "keydown",
      (event) => {
        if (/^(Arrow|[-+=]$)/.test(event.key)) event.stopPropagation();
      },
      { signal },
    );
    sheetElement.addEventListener(
      "scroll",
      (event) => {
        const scroller = event.target;
        if (scroller instanceof HTMLElement && scroller.matches("[data-sheet-scroll]")) {
          scroller.closest(".view")?.classList.toggle("scrolled", scroller.scrollTop > 0);
        }
      },
      { capture: true, passive: true, signal },
    );

    // Capture runs before the history's own popstate listener, which updates the view.
    window.addEventListener(
      "popstate",
      (event) => {
        swiped = "hasUAVisualTransition" in event && event.hasUAVisualTransition === true;
      },
      { capture: true, signal },
    );
    const stopHistory = props.history.subscribe(({ action, location }) => {
      if (action.type === "PUSH" || action.type === "REPLACE") return;
      settle();
      cancelAnimationFrame(searchFrame);
      searchFrame = 0;
      searchHasHistory = false;
      const view = readHref(location.href);
      const from = selected();
      const to = view.place ?? null;
      const nextGroup = view.group ?? "all";
      const update = () => {
        updateGroup(nextGroup);
        setFilter(view.filter ?? "all");
        setOpenOnly(nextGroup === "b" ? false : Boolean(view.openOnly));
        setQuery(view.query ?? "");
        if (view.place) openedFromMap = Boolean(location.state.gwanakFromMap);
        select(view.place, { fly: Boolean(view.place), scroll: true });
        flush();
        savePreferences();
        revealGroup(false);
      };
      if (to === from) void transition("browse", update, undefined, nextGroup);
      else if (from && to) void transition("place", update, placeToPlace);
      else if (from) void transition("close", update, placeToRow(from));
      else if (to) void transition("open", update, rowToPlace(to));
      swiped = false;
    });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) flushNote();
      },
      { signal },
    );
    window.addEventListener(
      "pagehide",
      (event) => {
        flushNote();
        if (!event.persisted) {
          campus?.destroy();
          campus = undefined;
        }
      },
      { signal },
    );

    const keys = bindKeys(
      settled({
        focusSearch(text) {
          // No transition: the search field must be on screen to take focus now.
          if (selected()) browse({ query: text }, false);
          else if (text !== undefined) changeQuery(text);
          search.focus();
          if (text === undefined) search.select();
        },
        focusListSearch() {
          if (selected()) return;
          search.focus();
          search.select();
        },
        escape() {
          const active = document.activeElement as HTMLElement | null;
          if (active?.id === "dnote") active.blur();
          else if (selected()) closePlace();
          else if (cursor()) {
            active?.blur();
            moveCursor(null);
          }
        },
        step(delta) {
          const list = listedPlaces();
          if (!list.length) return;
          const index = list.findIndex((p) => p.id === current());
          const next =
            index < 0
              ? list[delta > 0 ? 0 : list.length - 1]
              : list[Math.min(Math.max(index + delta, 0), list.length - 1)];
          if (selected()) openPlace(next.id, { fly: true, scroll: true });
          else focusRow(next.id);
        },
        jump(edge) {
          const target = listedPlaces().at(edge === "start" ? 0 : -1);
          if (!target) return;
          if (selected()) openPlace(target.id, { fly: true, scroll: true });
          else focusRow(target.id, edge);
        },
        stepCafe(delta) {
          const active = place();
          if (!active || (active.kind !== "building" && active.group !== "cafe")) return;
          const cafes = spotsInBuilding(active.n).filter((spot) => spot.group === "cafe");
          const target =
            active.kind === "building"
              ? cafes.at(delta === 1 ? 0 : -1)
              : cafes[cafes.indexOf(active) + delta];
          if (target) openPlace(target.id, { fly: true, scroll: true });
        },
        openParentBuilding() {
          const active = place();
          const building = active && parentBuilding(active);
          if (building) openPlace(building.id, { fly: true, scroll: true });
        },
        open() {
          const id = cursor();
          if (!selected() && id && getRow(id)) openPlace(id, { fly: true });
        },
        closePlace,
        undo,
        toggleVisit() {
          const id = current();
          if (id) visit(id);
        },
        toggleFavourite() {
          const id = current();
          if (id) favourite(id);
        },
        focusNote() {
          $("#dnote")?.focus();
        },
        stepGroup(delta) {
          const index = VIEWS.findIndex((g) => g.key === group());
          browse({ group: VIEWS[(index + delta + VIEWS.length) % VIEWS.length].key });
        },
        goGroup(index) {
          const target = VIEWS[index];
          if (target) browse({ group: target.key });
        },
        setFilter(next) {
          browse({ filter: next });
        },
        toggleNear,
        toggleMapFocus() {
          if (!campus) return;
          const row = cursor();
          if (!mapElement.contains(document.activeElement)) campus.focus();
          else if (selected()) $("#dtitle")?.focus();
          else if (row && getRow(row)) focusRow(row);
          else search.focus();
        },
        center() {
          const id = current();
          if (id) center(id);
        },
        locate() {
          campus?.locateMe();
        },
      }),
      search,
      help,
      VIEWS.map((g) => g.key),
    );

    setShortcuts(keys.shortcuts);

    const clock = setInterval(() => setNow(new Date()), 60_000);
    void document.fonts?.ready.then(() => {
      if (!signal.aborted) bottomSheet.layout();
    });
    void markStore.sync();
    void loadMap()
      .then(({ createMap }) => {
        if (signal.aborted) return;
        const initialTarget = pendingFlight;
        campus = createMap(
          mapElement,
          markStore,
          mapPadding(),
          (failed) => setMapError(failed ? "load" : ""),
          lang(),
          initialTarget,
        );
        if (pendingFlight === initialTarget) pendingFlight = null;
        campus.onPick((id) => {
          openPlace(id, { scroll: true, fromMap: true });
        });
        campus.onLocateError(() => setBlocked(true));
        campus.onLocate(setLocation);
        campus.setUtilities(activeLayers());
        queueMapUpdate();
        if (pendingFlight) center(pendingFlight);
      })
      .catch(() => setMapError("load"));
    // Apple devices show their system fonts (style.css), so they skip the Pretendard download.
    if (!APPLE) void loadFont().catch(() => {});

    return () => {
      flushNote();
      events.abort();
      clearInterval(clock);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(searchFrame);
      releaseKeys?.();
      releaseLayersKeys?.();
      keys.dispose();
      stopHistory();
      subscription.unsubscribe();
      stopStatus();
      stopPhotos();
      markStore.dispose();
      bottomSheet.destroy();
      campus?.destroy();
      document.documentElement.style.removeProperty("--sheet-visible");
    };
  });

  const runtime = createApp({ root: null });
  if (import.meta.env.SSR) {
    // @reactivescript/runtime's server show() HTML-escapes text, and Solid's SSR JSX transform
    // escapes it a second time, turning "&" into "&amp;". Leave escaping to Solid.
    const serverShow = runtime.show;
    runtime.show = (value) => (typeof value === "string" ? value : serverShow(value));
  }
  const view = createCampusView(runtime);
  return createComponent(CampusViewContext, {
    value: {
      get group() {
        return group();
      },
      get filter() {
        return filter();
      },
      get openOnly() {
        return openOnly();
      },
      get query() {
        return query();
      },
      get places() {
        return places();
      },
      get sections() {
        return sections();
      },
      get place() {
        return place();
      },
      get selected() {
        return selected();
      },
      marks,
      get now() {
        return now();
      },
      get near() {
        return near();
      },
      get here() {
        return here();
      },
      get count() {
        return count();
      },
      get emptyMessage() {
        return emptyMessage();
      },
      get progress() {
        return progress();
      },
      get mapError() {
        return mapError() === "load" ? t().mapError : "";
      },
      get grabLabel() {
        return t()[GRABBER_LABEL[detent()]];
      },
      get shortcuts() {
        return shortcutHelp(shortcuts(), lang());
      },
      get lang() {
        return lang();
      },
      get t() {
        return t();
      },
      get note() {
        return draftNote() ?? marks[selected() ?? ""]?.note ?? "";
      },
      get photos() {
        return placePhotos();
      },
      get client() {
        return client();
      },
      get account() {
        return account();
      },
      get sync() {
        return sync();
      },
      get profileOpen() {
        return profileOpen();
      },
      get layersOpen() {
        return layersOpen();
      },
      get activeLayers() {
        return activeLayers();
      },
      get matchingLayers() {
        return matchingLayers();
      },
      get accountBusy() {
        return accountBusy();
      },
      get accountError() {
        const error = accountError();
        return error === "signIn" ? t().signInError : error === "signOut" ? t().signOutError : "";
      },
      onVisit: visit,
      onFavourite: favourite,
      onFocusPlace: moveCursor,
      onOpen: (id) => openPlace(id, { fly: true }),
      onRelatedPlace: (id) => openPlace(id, { fly: true, scroll: true }),
      onClosePlace: closePlace,
      onQuery: changeQuery,
      onFocusSearch() {
        if (sheet?.isMobile && sheet.detent !== "large") sheet.snap("large");
      },
      onFinishSearch: finishSearch,
      onGroup: (group) => browse({ group }),
      onFilter: (filter) => browse({ filter }),
      onOpenOnly: toggleOpenOnly,
      onSectionAction: runSectionAction,
      onNear: toggleNear,
      onGrab() {
        if (sheet?.detent === "large") sheet.snap("collapsed");
        else sheet?.nudge(1);
      },
      onGrabKeyDown(event) {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        sheet?.nudge(event.key === "ArrowUp" ? 1 : -1);
      },
      onNote: editNote,
      onFlushNote: flushNote,
      onPickPhotos: () => $<HTMLInputElement>("#place-photos-input")?.click(),
      onAddPhotos(input) {
        const id = selected();
        if (id && input.files?.length) void photos?.add(id, Array.from(input.files));
        input.value = "";
      },
      onRemovePhoto(photo) {
        if (confirm(t().deletePhotoConfirm)) void photos?.remove(photo);
      },
      onProfileToggle: profileToggle,
      onSignIn: signIn,
      onSignOut: signOut,
      onToggleLayer: toggleLayer,
      onClearLayers: clearLayers,
      onLayersToggle: layersToggle,
      onLang: setLang,
    },
    get children() {
      return view();
    },
  });
}
