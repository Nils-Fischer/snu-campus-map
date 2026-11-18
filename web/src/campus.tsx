import type { RouterHistory } from "@tanstack/solid-router";
import { createClientOnlyFn } from "@tanstack/solid-start";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  flush,
  onSettled,
  untrack,
} from "solid-js";
import { PlaceList } from "./place-list";
import {
  FILTERS,
  groupProgress,
  metresFrom,
  visiblePlaces,
  type Filter,
  type Position,
} from "./checklist";
import { GROUPS, GROUP_BY_KEY, PLACE_BY_ID, type GroupKey } from "./data";
import { bindKeys, holdKeys } from "./keys";
import type { CampusMap } from "./map";
import { PlaceDetail, type PlacePhotos } from "./place-detail";
import { PhotoStore, type Photo } from "./photos";
import { Profile, type GroupProgress } from "./profile";
import { Sheet, type Detent } from "./sheet";
import { MarkStore, type Account, type Mark, type SyncState } from "./store";
import { placeTitle, readHref, viewHref } from "./url";
import { Close, Glyph } from "./visuals";

const GRABBER_LABEL: Record<Detent, string> = {
  collapsed: "Expand panel",
  medium: "Expand panel to full height",
  large: "Collapse panel",
};
const EMPTY_PHOTOS: PlacePhotos = { list: [], busy: 0, error: "" };
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const makeBrowserStores = createClientOnlyFn(() => ({
  marks: new MarkStore(),
  photos: new PhotoStore(),
}));
const loadMap = createClientOnlyFn(() => import("./map"));
const loadFont = createClientOnlyFn(
  () => import("pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"),
);

export function CampusApp(props: {
  initial: { view: ReturnType<typeof readHref>; now: number };
  history: RouterHistory;
}) {
  const { view: initial, now: initialTime } = untrack(() => props.initial);
  const [group, setGroup] = createSignal<GroupKey>(
    PLACE_BY_ID.get(initial.place ?? "")?.group ?? initial.group ?? "b",
  );
  const [filter, setFilter] = createSignal<Filter>(initial.filter ?? "all");
  const [query, setQuery] = createSignal(initial.query ?? "");
  const [selected, setSelected] = createSignal<string | null>(initial.place);
  const [cursor, setCursor] = createSignal<string | null>(initial.place);
  const [near, setNear] = createSignal(false);
  const [position, setPosition] = createSignal<Position | null>(null);
  const [blocked, setBlocked] = createSignal(false);
  const [now, setNow] = createSignal(new Date(initialTime));
  const [grabLabel, setGrabLabel] = createSignal(GRABBER_LABEL.collapsed);
  const [account, setAccount] = createSignal<Account | null>(null);
  const [sync, setSync] = createSignal<SyncState>("local");
  const [profileOpen, setProfileOpen] = createSignal(false);
  const [accountBusy, setAccountBusy] = createSignal(false);
  const [accountError, setAccountError] = createSignal("");
  const [photoVersion, setPhotoVersion] = createSignal(0);
  const [draftNote, setDraftNote] = createSignal<string>();
  const [mapError, setMapError] = createSignal(
    MAPBOX_TOKEN ? "" : "The map needs a Mapbox token (VITE_MAPBOX_TOKEN).",
  );
  const [marks, setMarks] = createStore<Record<string, Mark | undefined>>({});

  const place = () => PLACE_BY_ID.get(selected() ?? "");
  const here = () => (near() ? position() : null);
  const found = createMemo(() =>
    visiblePlaces(group(), filter(), query().trim().toLowerCase(), marks),
  );
  const places = createMemo(() => {
    const available = found();
    const point = here();
    if (!point) return available;
    const distances = new Map(available.map((p) => [p.id, metresFrom(point, p)]));
    return available.toSorted((a, b) => distances.get(a.id)! - distances.get(b.id)!);
  });
  const shownPlaces = createMemo(() => new Set(found().map((p) => p.id)));
  const stats = GROUPS.map((g) => [g.key, createMemo(() => groupProgress(g.key, marks))] as const);
  const progress = createMemo(
    () => Object.fromEntries(stats.map(([key, stat]) => [key, stat()])) as GroupProgress,
  );
  const count = () => {
    const name = GROUP_BY_KEY[group()].label.toLowerCase();
    const { total, visited } = progress()[group()];
    const left = total - visited;
    const size = places().length;
    const text =
      size === total
        ? `${total} ${name}, ${left ? `${left} to visit` : "all visited"}`
        : `${size} of ${total} ${name}`;
    if (!near() || here()) return text;
    return (
      text +
      (blocked() ? ". Allow location access to sort by distance." : ". Finding your location…")
    );
  };
  const emptyMessage = () => {
    if (!query().trim()) {
      if (filter() === "fav")
        return "No favourites here yet. Star a place to keep it on your shortlist.";
      if (filter() === "done")
        return "Nothing checked off here yet. Tick a place after you visit it.";
      if (filter() === "todo") return "You have visited every place in this group.";
    }
    return "No places match this search. Try the Korean name or the building number.";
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
  let frame = 0;
  let searchFrame = 0;
  let releaseKeys: (() => void) | undefined;
  const changedMapIds = new Set<string>();
  let previousShown = new Set<string>();
  const getRow = (id: string) => $(`#list .row[data-id="${CSS.escape(id)}"]`);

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
      campus?.update(group(), shown, selected() ?? cursor(), [...changedMapIds]);
      changedMapIds.clear();
    });
  }

  createEffect(() => [group(), shownPlaces(), selected(), cursor()], queueMapUpdate);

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

  function revealGroup(smooth = true) {
    const pill = groups.querySelector<HTMLElement>(`.grp[data-g="${group()}"]`);
    if (!pill) return;
    const left = pill.offsetLeft - 16;
    const right = pill.offsetLeft + pill.offsetWidth + 16 - groups.clientWidth;
    const target = Math.min(Math.max(groups.scrollLeft, right), left);
    if (target === groups.scrollLeft) return;
    const motion = smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    groups.scrollTo({ left: target, behavior: motion ? "smooth" : "auto" });
  }

  function savePreferences() {
    try {
      localStorage.setItem("gp-ui", JSON.stringify({ group: group(), filter: filter() }));
    } catch {
      // The current view still works without local storage.
    }
  }

  function restorePreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem("gp-ui") ?? "{}");
      if (!initial.place && !initial.group && Object.hasOwn(GROUP_BY_KEY, saved.group))
        setGroup(saved.group);
      if (!initial.filter && FILTERS.some(([key]) => key === saved.filter)) setFilter(saved.filter);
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
      query: query().trim(),
    });
    if (href === history.location.href) return;
    if (mode === "push") history.push(href, { gwanakDetail: true });
    else history.replace(href, history.location.state);
  }

  function changeGroup(next: GroupKey, updateUrl = true) {
    if (next === group()) return;
    setGroup(next);
    flush();
    savePreferences();
    revealGroup();
    if (updateUrl) writeUrl("replace");
  }

  function changeFilter(next: Filter) {
    if (next === filter()) return;
    setFilter(next);
    flush();
    savePreferences();
    writeUrl("replace");
  }

  function changeQuery(text: string) {
    setQuery(text);
    if (searchFrame) return;
    searchFrame = requestAnimationFrame(() => {
      searchFrame = 0;
      if (!selected()) writeUrl("replace");
    });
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

  function select(
    id: string | null,
    options: { fly?: boolean; scroll?: boolean; fromHistory?: boolean } = {},
  ) {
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
      document.body.classList.toggle("has-detail", Boolean(id));
      sheet?.layout();
      document.title = placeTitle(id);
      if (id) {
        if (sheet?.detent === "collapsed") sheet.snap("medium");
        $("#dtitle")?.focus({ preventScroll: true });
      } else {
        browseScroll.scrollTop = scrollBeforeDetail;
        if (detentBeforeDetail) sheet?.snap(detentBeforeDetail);
        detentBeforeDetail = undefined;
        if (restoreFocus && previous)
          getRow(previous)?.querySelector<HTMLElement>(".main")?.focus({ preventScroll: true });
      }

      if (!options.fromHistory) {
        if (!previous) writeUrl("push");
        else if (!id && props.history.location.state.gwanakDetail) props.history.back();
        else writeUrl("replace");
      }
    }
    if (id && options.fly) center(id);
    else pendingFlight = null;
    if (id && options.scroll) getRow(id)?.scrollIntoView({ block: "nearest" });
  }

  function openRelated(id: string) {
    changeGroup(PLACE_BY_ID.get(id)!.group, false);
    select(id, { fly: true, scroll: true });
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

  function focusRow(id: string) {
    const row = getRow(id);
    if (!row) return;
    if (sheet?.isMobile && sheet.detent === "collapsed") sheet.snap("medium");
    row.querySelector<HTMLElement>(".main")?.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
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
      setAccountError("Could not start sign-in. Check your connection and try again.");
    }
  }

  async function signOut() {
    if (store?.unsaved && !confirm("Some changes have not synced yet. Sign out and lose them?"))
      return;
    setAccountBusy(true);
    flushNote();
    try {
      await store?.signOut();
      location.reload();
    } catch {
      setAccountError("Could not sign out. Check your connection.");
      setAccountBusy(false);
    }
  }

  const current = () => selected() ?? cursor();
  const placePhotos = createMemo((): PlacePhotos => {
    photoVersion();
    const id = selected();
    return photos && id
      ? {
          list: photos.forPlace(id).slice(),
          busy: photos.uploading.get(id) ?? 0,
          error: photos.errors.get(id) ?? "",
        }
      : EMPTY_PHOTOS;
  });

  onSettled(() => {
    const events = new AbortController();
    const { signal } = events;
    const { marks: markStore, photos: photoStore } = makeBrowserStores();
    store = markStore;
    photos = photoStore;
    let photosFor: string | undefined;
    function updateAccount() {
      setAccount(markStore.account);
      setSync(markStore.state);
      const user = markStore.account?.id;
      if (!user || user === photosFor || markStore.state !== "synced") return;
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
        const index = focusedId ? places().findIndex((p) => p.id === focusedId) : -1;
        setMarks((draft) => {
          for (const { type, value, previousValue } of changes) {
            const { id, v, vAt, s, note } = value;
            if (type === "delete") delete draft[id];
            else draft[id] = { v, vAt, s, note };
            if (type === "delete" ? v : v !== previousValue?.v) changedMapIds.add(id);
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
            if (focused?.isConnected) focused.focus({ preventScroll: true });
            else if (index >= 0 && places().length)
              focusRow(places()[Math.min(index, places().length - 1)].id);
          });
      },
      { includeInitialState: true },
    );

    restorePreferences();
    const bottomSheet = (sheet = new Sheet(sheetElement, {
      onMove: (visible) =>
        document.documentElement.style.setProperty("--sheet-visible", `${Math.round(visible)}px`),
      onDetent: (detent) => setGrabLabel(GRABBER_LABEL[detent]),
    }));
    if (initial.place) {
      document.body.classList.add("has-detail");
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

    const stopHistory = props.history.subscribe(({ action, location }) => {
      if (action.type === "PUSH" || action.type === "REPLACE") return;
      const { place: id } = readHref(location.href);
      if (id) changeGroup(PLACE_BY_ID.get(id)!.group, false);
      select(id, { fly: Boolean(id), scroll: true, fromHistory: true });
      writeUrl("replace");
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

    const stopKeys = bindKeys(
      {
        focusSearch(text) {
          if (text !== undefined) {
            if (selected()) select(null);
            changeQuery(text);
          }
          search.focus();
          if (text === undefined) search.select();
        },
        escape() {
          const active = document.activeElement as HTMLElement | null;
          if (active?.id === "dnote") active.blur();
          else if (selected()) select(null);
          else if (cursor()) {
            active?.blur();
            moveCursor(null);
          }
        },
        step(delta) {
          const list = places();
          if (!list.length) return;
          const index = list.findIndex((p) => p.id === current());
          const next =
            index < 0
              ? list[delta > 0 ? 0 : list.length - 1]
              : list[Math.min(Math.max(index + delta, 0), list.length - 1)];
          if (selected()) select(next.id, { fly: true, scroll: true });
          else focusRow(next.id);
        },
        open() {
          const id = cursor();
          if (!selected() && id && getRow(id)) select(id, { fly: true });
        },
        back() {
          if (selected()) select(null);
        },
        toggleVisit() {
          const id = current();
          if (id) visit(id);
        },
        toggleStar() {
          const id = current();
          if (id) favourite(id);
        },
        focusNote() {
          $("#dnote")?.focus();
        },
        stepGroup(delta) {
          const index = GROUPS.findIndex((g) => g.key === group());
          if (selected()) select(null);
          changeGroup(GROUPS[(index + delta + GROUPS.length) % GROUPS.length].key);
        },
        goGroup(index) {
          const target = GROUPS[index];
          if (!target) return;
          if (selected()) select(null);
          changeGroup(target.key);
        },
        setFilter(next) {
          if (selected()) select(null);
          changeFilter(next);
        },
        toggleNear,
        toggleMapFocus() {
          if (!campus) return;
          if (!mapElement.contains(document.activeElement)) campus.focus();
          else if (selected()) $("#dtitle")?.focus();
          else if (cursor() && getRow(cursor()!)) focusRow(cursor()!);
          else search.focus();
        },
        center() {
          const id = current();
          if (id) center(id);
        },
        locate() {
          campus?.locateMe();
        },
      },
      search,
      help,
      GROUPS.map((g) => g.label),
    );

    const clock = setInterval(() => setNow(new Date()), 60_000);
    void document.fonts?.ready.then(() => {
      if (!signal.aborted) bottomSheet.layout();
    });
    void markStore.sync();
    if (MAPBOX_TOKEN) {
      void loadMap()
        .then(({ createMap }) => {
          if (signal.aborted) return;
          campus = createMap(mapElement, MAPBOX_TOKEN, markStore, mapPadding());
          campus.onPick((id) => {
            const target = PLACE_BY_ID.get(id);
            if (!target) return;
            changeGroup(target.group, false);
            select(id, { scroll: true });
          });
          campus.onLocateError(() => setBlocked(true));
          campus.onLocate(setLocation);
          queueMapUpdate();
          if (pendingFlight) center(pendingFlight);
        })
        .catch(() => setMapError("The map could not load."));
    }
    void loadFont().catch(() => {});

    return () => {
      flushNote();
      events.abort();
      clearInterval(clock);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(searchFrame);
      releaseKeys?.();
      stopKeys();
      stopHistory();
      subscription.unsubscribe();
      stopStatus();
      stopPhotos();
      markStore.dispose();
      bottomSheet.destroy();
      campus?.destroy();
      document.body.classList.remove("has-detail");
      document.documentElement.style.removeProperty("--sheet-visible");
    };
  });

  return (
    <>
      <div class="app">
        <div
          class="map"
          id="map"
          ref={(element) => {
            mapElement = element;
          }}
          onKeyDown={(event) => {
            if (/^(Arrow|[-+=]$)/.test(event.key)) event.stopPropagation();
          }}
        >
          <Show when={mapError()}>
            <p class="map-error" role="status">
              {mapError()}
            </p>
          </Show>
        </div>
        <section
          class="sheet"
          id="sheet"
          ref={(element) => {
            sheetElement = element;
          }}
          aria-label="Places"
        >
          <div class="grab" data-sheet-handle>
            <button
              class="grabber"
              type="button"
              aria-label={grabLabel()}
              onClick={() =>
                sheet?.detent === "large" ? sheet.snap("collapsed") : sheet?.nudge(1)
              }
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                sheet?.nudge(event.key === "ArrowUp" ? 1 : -1);
              }}
            >
              <span />
            </button>
          </div>
          <div class="view" id="browse" hidden={Boolean(selected())}>
            <header class="head" data-sheet-handle data-sheet-peek>
              <h1 class="vh">Gwanak Passport</h1>
              <label class="search">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="8.5" cy="8.5" r="5.5" />
                  <path d="m13 13 4 4" />
                </svg>
                <input
                  id="q"
                  ref={(element) => {
                    search = element;
                  }}
                  type="search"
                  enterkeyhint="search"
                  placeholder="Search name, 한글, or number"
                  autocomplete="off"
                  aria-label="Search places"
                  aria-keyshortcuts="/"
                  value={query()}
                  onInput={(event) => changeQuery(event.currentTarget.value)}
                  onFocus={() => {
                    if (sheet?.isMobile && sheet.detent !== "large") sheet.snap("large");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
                <kbd class="key-hint" aria-hidden="true">
                  /
                </kbd>
              </label>
            </header>
            <div
              class="scroll"
              id="browse-scroll"
              ref={(element) => {
                browseScroll = element;
              }}
              data-sheet-scroll
            >
              <div
                class="groups"
                id="groups"
                ref={(element) => {
                  groups = element;
                }}
                role="group"
                aria-label="Place groups"
              >
                <For each={GROUPS}>
                  {(item) => {
                    const stat = () => progress()[item.key];
                    return (
                      <button
                        class="grp"
                        type="button"
                        data-g={item.key}
                        aria-pressed={item.key === group() ? "true" : "false"}
                        style={{
                          "--gc": item.color,
                          "--p": `${stat().total ? (stat().visited / stat().total) * 100 : 0}%`,
                        }}
                        aria-label={`${item.label}, ${stat().visited} of ${stat().total} visited`}
                        onClick={() => changeGroup(item.key)}
                      >
                        <span class="poi">
                          <Glyph name={item.glyph} />
                        </span>
                        <span class="gl">{item.label}</span>
                        <span class="gn">
                          <b>{stat().visited}</b>/<span>{stat().total}</span>
                        </span>
                      </button>
                    );
                  }}
                </For>
              </div>
              <div class="filterbar">
                <div class="seg" role="group" aria-label="Show">
                  <For each={FILTERS}>
                    {([key, label]) => (
                      <button
                        class="chip"
                        type="button"
                        aria-pressed={filter() === key ? "true" : "false"}
                        onClick={() => changeFilter(key)}
                      >
                        {label}
                      </button>
                    )}
                  </For>
                </div>
                <button
                  class="near"
                  type="button"
                  aria-pressed={near() ? "true" : "false"}
                  aria-label="Nearest first"
                  title="Nearest first"
                  onClick={toggleNear}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M17 3 3 9.2l6.1 1.7L10.8 17z" />
                  </svg>
                </button>
              </div>
              <p class="count" aria-live="polite">
                {count()}
              </p>
              <PlaceList
                group={group()}
                places={places()}
                marks={marks}
                selected={selected()}
                here={here()}
                now={now()}
                emptyMessage={emptyMessage()}
                onVisit={visit}
                onFavourite={favourite}
                onOpen={(id) => select(id, { fly: true })}
                onFocusPlace={moveCursor}
              />
            </div>
          </div>
          <section
            class={["view place", { "has-photo": Boolean(place()?.photo) }]}
            style={{ "--gc": GROUP_BY_KEY[place()?.group ?? group()].color }}
            id="detail"
            ref={(element) => {
              detail = element;
            }}
            hidden={!place()}
            aria-label="Place details"
          >
            <Show when={place()} keyed>
              {(currentPlace) => (
                <PlaceDetail
                  place={currentPlace}
                  marks={marks}
                  now={now()}
                  signedIn={Boolean(account())}
                  photos={placePhotos()}
                  note={draftNote() ?? marks[currentPlace.id]?.note ?? ""}
                  onNote={editNote}
                  onFlushNote={flushNote}
                  onVisit={visit}
                  onFavourite={favourite}
                  onOpen={openRelated}
                  onClose={() => select(null)}
                  onAddPhotos={(files) => void photos?.add(currentPlace.id, files)}
                  onRemovePhoto={(photo: Photo) => void photos?.remove(photo)}
                />
              )}
            </Show>
          </section>
        </section>
        <Profile
          account={account()}
          state={sync()}
          progress={progress()}
          open={profileOpen()}
          busy={accountBusy()}
          error={accountError()}
          onToggle={profileToggle}
          onSignIn={signIn}
          onSignOut={signOut}
        />
      </div>
      <dialog
        id="keys"
        class="keys"
        ref={(element) => {
          help = element;
        }}
        aria-labelledby="keys-title"
      >
        <form method="dialog">
          <header class="keys-head">
            <h2 id="keys-title">Keyboard shortcuts</h2>
            <button class="x" type="submit" aria-label="Close">
              <Close />
            </button>
          </header>
          <div class="keys-body" />
        </form>
      </dialog>
    </>
  );
}
