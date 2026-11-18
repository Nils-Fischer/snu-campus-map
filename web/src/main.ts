import "./style.css";
import { checklistQueries, type Filter } from "./checklist";
import {
  BUILDING_BY_NUMBER,
  BUILDING_TYPE,
  GROUP_BY_KEY,
  GROUPS,
  PLACE_BY_ID,
  PLACES,
  STATUS_LABEL,
  kindLabel,
  type GroupKey,
  type Place,
} from "./data";
import { checkSvg, glyphSvg } from "./icons";
import type { CampusMap } from "./map";
import { MarkStore, type Mark, type SyncState } from "./store";

type Sort = "number" | "near";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const esc = (value: string | number | null | undefined) =>
  String(value ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

const STAR =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg>';

const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
const mapModule = token ? import("./map") : undefined;
let campus: CampusMap | undefined;
let pendingFlight: string | null = null;

const store = new MarkStore();
const ui = (() => {
  try {
    return JSON.parse(localStorage.getItem("gp-ui") ?? "{}") as {
      group?: GroupKey;
      filter?: Filter;
    };
  } catch {
    return {};
  }
})();
let group: GroupKey = ui.group && GROUP_BY_KEY[ui.group] ? ui.group : "b";
let filter: Filter = ui.filter ?? "all";
let sort: Sort = "number";
let query = "";
let selected: string | null = null;
let here: { lat: number; lon: number } | null = null;
let locationBlocked = false;
const { visible, progress, visited, setView } = checklistQueries(store.marks, {
  group,
  filter,
  query,
  here,
});

const saveUi = () => {
  try {
    localStorage.setItem("gp-ui", JSON.stringify({ group, filter }));
  } catch {
    // Not important.
  }
};

const floorLabel = (f?: string) => (f ? (/^B/i.test(f) ? f.toUpperCase() : `${f}F`) : "");
const distanceLabel = (d: number) => {
  return d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
};

/** Where a spot is, in campus shorthand: "63동 1F". */
const whereLabel = (p: Place) => [p.n && `${p.n}동`, floorLabel(p.f)].filter(Boolean).join(" ");

/** The marker a place has on the map, so the list and the map share one look. */
function badge(p: Place, visited: boolean): string {
  if (p.kind === "building")
    return `<span class="plate${visited ? " done" : ""}">${visited ? checkSvg() : ""}${esc(p.n)}</span>`;
  return `<span class="poi${visited ? " done" : ""}">${visited ? checkSvg() : glyphSvg(p.glyph)}</span>`;
}

// ---------- header ----------
function initGroups() {
  const tiles = GROUPS.map((g) => {
    return `<button class="grp" type="button" style="--gc:${g.color}" data-g="${g.key}" aria-pressed="${g.key === group}">
      <span class="poi">${glyphSvg(g.glyph)}</span>
      <span class="gn"><b></b>/<span></span></span>
      <span class="gl">${g.label}</span>
      <span class="bar"><i></i></span></button>`;
  }).join("");
  $("#groups").innerHTML =
    '<div class="total"><b><span></span><small>%</small></b><span></span><span></span></div>' +
    tiles;
  renderProgress();
}

function renderProgress() {
  let done = 0;
  let stars = 0;
  for (const { group: key, total, visited, stars: favourites } of progress.toArray) {
    done += visited;
    stars += favourites;
    const button = $(`.grp[data-g="${key}"]`);
    setText(button.querySelector(".gn b")!, String(visited));
    setText(button.querySelector(".gn span")!, String(total));
    button.querySelector<HTMLElement>(".bar i")!.style.width = `${(visited / total) * 100}%`;
  }
  const percent = (done / PLACES.length) * 100;
  $(".total").style.setProperty("--pct", `${percent}%`);
  setText($(".total b span"), String(Math.round(percent)));
  setText($(".total > span:nth-child(2)"), `${done} of ${PLACES.length}`);
  const summary = $(".total > span:last-child");
  const text = stars
    ? `visited, ${stars} <span class="tstar" aria-label="favourites">★</span>`
    : "visited";
  if (summary.innerHTML !== text) summary.innerHTML = text;
}

function setGroup(next: GroupKey) {
  if (next === group) return false;
  $(`.grp[data-g="${group}"]`).setAttribute("aria-pressed", "false");
  group = next;
  $(`.grp[data-g="${group}"]`).setAttribute("aria-pressed", "true");
  saveUi();
  return true;
}

const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["todo", "To visit"],
  ["done", "Visited"],
  ["fav", "Favourites"],
];
function initChips() {
  $("#chips").innerHTML = FILTERS.map(
    ([k, l]) =>
      `<button class="chip" type="button" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`,
  ).join("");
}

const SYNC_TEXT: Record<SyncState, string> = {
  local: "Saved on this device",
  connecting: "Connecting…",
  synced: "Synced",
  saving: "Saving…",
  offline: "Offline. Changes sync later.",
  "bad-key": "Sync key was rejected",
};
function renderSync() {
  const el = $("#sync");
  setText(el, SYNC_TEXT[store.state]);
  el.dataset.state = store.state;
}

function setText(node: Node, text: string) {
  if (node.textContent !== text) node.textContent = text;
}

// ---------- list ----------
function rowSub(p: Place): string {
  const parts: string[] = [];
  if (p.en && p.ko) parts.push(`<span class="ko">${esc(p.ko)}</span>`);
  if (p.kind === "building") {
    if (p.t && BUILDING_TYPE[p.t])
      parts.push(`<span class="tag">${esc(BUILDING_TYPE[p.t])}</span>`);
  } else {
    const where = whereLabel(p);
    if (where) parts.push(`<span class="tag">${esc(where)}</span>`);
  }
  if (p.st) parts.push(`<span class="tag warn">${esc(STATUS_LABEL[p.st] ?? p.st)}</span>`);
  return parts.join("");
}

const list = $<HTMLUListElement>("#list");
const rowTemplate = document.createElement("template");
const rows = new Map<string, HTMLLIElement>();
const empty = document.createElement("li");
empty.className = "empty";
let listGroup: GroupKey | undefined;
const shown = new Set<string>();
const changedMapIds = new Set<string>();
let mapFrame = 0;

function queueMapUpdate(ids: readonly string[] = []) {
  for (const id of ids) changedMapIds.add(id);
  if (mapFrame) return;
  mapFrame = requestAnimationFrame(() => {
    mapFrame = 0;
    campus?.update(group, shown, selected, [...changedMapIds]);
    changedMapIds.clear();
  });
}

function patchRow(row: HTMLLIElement, p: Place, mark: Mark) {
  const check = row.querySelector(".chk")!;
  const pressed = String(Boolean(mark.v));
  if (check.getAttribute("aria-pressed") !== pressed) {
    row.classList.toggle("done", Boolean(mark.v));
    check.setAttribute("aria-pressed", pressed);
    check.setAttribute("title", mark.v ? "Visited. Click to undo." : "Mark visited");
    check.innerHTML = badge(p, Boolean(mark.v));
  }
  const star = row.querySelector(".star")!;
  const favourite = String(Boolean(mark.s));
  if (star.getAttribute("aria-pressed") !== favourite) star.setAttribute("aria-pressed", favourite);
}

function addRows(places: Place[]) {
  const missing = places.filter((p) => !rows.has(p.id));
  if (!missing.length) return;
  rowTemplate.innerHTML = missing
    .map((p) => {
      const mark = store.get(p.id);
      return `<li class="row${mark.v ? " done" : ""}${p.id === selected ? " sel" : ""}" data-id="${esc(p.id)}">
    <button class="chk" type="button" aria-pressed="${Boolean(mark.v)}" aria-label="Visited: ${esc(p.name)}" title="${mark.v ? "Visited. Click to undo." : "Mark visited"}">${badge(p, Boolean(mark.v))}</button>
    <button class="main" type="button"><span class="nm">${esc(p.name)}</span><span class="sub">${rowSub(p)}</span></button>
    <button class="star" type="button" aria-pressed="${Boolean(mark.s)}" aria-label="Favourite: ${esc(p.name)}">${STAR}</button></li>`;
    })
    .join("");
  for (const row of rowTemplate.content.children) {
    const item = row as HTMLLIElement;
    rows.set(item.dataset.id!, item);
  }
}

function renderCount(size: number) {
  const g = GROUP_BY_KEY[group];
  const stats = progress.toArray.find((row) => row.group === group);
  if (!stats) return;
  const left = stats.total - stats.visited;
  const noun = g.label.toLowerCase();
  let count =
    size === stats.total
      ? `${stats.total} ${noun}, ${left ? `${left} to visit` : "all visited"}`
      : `${size} of ${stats.total} ${noun}`;
  if (sort === "near" && !here)
    count += locationBlocked
      ? ". Allow location access to sort by distance."
      : ". Finding your location…";
  setText($("#count"), count);
}

function renderList() {
  if (listGroup !== group) {
    list.style.setProperty("--gc", GROUP_BY_KEY[group].color);
    listGroup = group;
  }
  setView({ group, filter, query, here: sort === "near" ? here : null });
  renderCount(visible.size);
  renderEmpty();
  queueMapUpdate();
}

function renderEmpty() {
  if (visible.size) {
    empty.remove();
    return;
  }
  const text = query
    ? "No places match this search. Try the Korean name or the building number."
    : filter === "fav"
      ? "No favourites here yet. Star a place to keep it on your shortlist."
      : filter === "done"
        ? "Nothing checked off here yet. Tick a place after you visit it."
        : filter === "todo"
          ? "You have visited every place in this group."
          : "No places match this search. Try the Korean name or the building number.";
  setText(empty, text);
  if (!empty.parentNode) list.append(empty);
}
// ---------- detail ----------
const EXTERNAL =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3H3.5A.5.5 0 0 0 3 3.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V10M9 3h4v4M13 3 7.5 8.5"/></svg>';
const PHONE =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 2.5 3.4 2.6c-.6.1-1 .6-.9 1.2.6 5 4.5 8.9 9.5 9.5.6.1 1.1-.3 1.2-.9l.1-1.8-2.6-1.1-1.3 1.3a7.6 7.6 0 0 1-3.6-3.6l1.3-1.3z"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
const detail = $("#detail");

function linkButtons(p: Place): string {
  const name = encodeURIComponent(p.ko || p.name);
  const naver = encodeURIComponent((p.n ? `서울대 ${p.n}동 ` : "서울대 ") + (p.ko || p.name));
  return `<div class="links">
    <a href="https://map.kakao.com/link/map/${name},${p.lat},${p.lon}" target="_blank" rel="noopener">Kakao Map${EXTERNAL}</a>
    <a href="https://map.naver.com/p/search/${naver}" target="_blank" rel="noopener">Naver Map${EXTERNAL}</a>
    ${p.web ? `<a href="${esc(p.web)}" target="_blank" rel="noopener">Website${EXTERNAL}</a>` : ""}
    ${p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}">${PHONE}${esc(p.phone)}</a>` : ""}
  </div>`;
}

function renderDetail() {
  const p = selected ? PLACE_BY_ID.get(selected) : undefined;
  if (!p) {
    detail.hidden = true;
    detail.replaceChildren();
    document.body.classList.remove("has-detail");
    return;
  }
  const g = GROUP_BY_KEY[p.group];
  detail.style.setProperty("--gc", g.color);
  const where = whereLabel(p);
  const kind =
    p.kind === "building"
      ? `${kindLabel(p)} ${p.n}`
      : `${kindLabel(p)}${where ? ` in ${where}` : ""}`;

  let body = "";
  if (p.st) body += `<p class="warn">${esc(STATUS_LABEL[p.st] ?? p.st)}. Check before you go.</p>`;
  if (p.t === "storage_building" || p.t === "utility_building")
    body += `<p class="warn">Storage or utility building. Students may not be allowed inside.</p>`;
  if (p.wd || p.sa || p.su || p.seats || p.hn) {
    body += `<section class="d-sec"><h3>Listed hours</h3><dl class="hours">
      ${p.wd ? `<dt>Weekdays</dt><dd>${esc(p.wd)}</dd>` : ""}
      ${p.sa ? `<dt>Saturday</dt><dd>${esc(p.sa)}</dd>` : ""}
      ${p.su ? `<dt>Sun, holiday</dt><dd>${esc(p.su)}</dd>` : ""}
      ${p.hn ? `<dt>Notes</dt><dd>${esc(p.hn)}</dd>` : ""}
      ${p.seats ? `<dt>Seats</dt><dd>${p.seats}</dd>` : ""}</dl></section>`;
  }
  const chip = (s: Place, text: string) =>
    `<button type="button" data-go="${esc(s.id)}" style="--gc:${GROUP_BY_KEY[s.group].color}">${badge(s, Boolean(store.get(s.id).v))}<span>${esc(text)}</span></button>`;
  if (p.kind === "building") {
    const inside = PLACES.filter((s) => s.kind === "spot" && s.n === p.n);
    if (inside.length)
      body += `<section class="d-sec"><h3>Inside ${esc(p.n)}동</h3><div class="inside">${inside
        .map((s) => chip(s, s.name))
        .join("")}</div></section>`;
  } else {
    const b = p.n ? BUILDING_BY_NUMBER.get(p.n) : undefined;
    if (b)
      body += `<section class="d-sec"><h3>Building</h3><div class="inside">${chip(b, b.name)}</div></section>`;
  }
  const photo = p.photo ? `/photos/${encodeURIComponent(p.photo)}` : "";
  detail.innerHTML = `${
    photo
      ? `<div class="photo">
    <img src="${photo}-480.webp" srcset="${photo}-480.webp 480w, ${photo}-768.webp 768w" sizes="(max-width: 760px) 100vw, 372px" width="480" height="270" alt="" loading="lazy" decoding="async">
    <span class="photo-fallback" hidden>Photo unavailable</span>
  </div>`
      : ""
  }
    <button class="x" id="dclose" type="button" aria-label="Close">${CLOSE}</button>
    <div class="d-body">
      <div class="d-top">
        <p class="kind">${esc(kind)}</p>
        <h2>${esc(p.name)}</h2>
        ${p.en && p.ko ? `<p class="ko">${esc(p.ko)}</p>` : ""}
      </div>
      <div class="acts">
        <button class="btn visit" id="dvisit" type="button">${checkSvg()}<span></span></button>
        <button class="btn fav" id="dfav" type="button" aria-label="Favourite">${STAR}</button>
      </div>
      ${body}
      <section class="d-sec"><h3><label for="dnote">Your notes</label></h3>
      <textarea class="note" id="dnote" rows="3" maxlength="4000" placeholder="Quiet tables on 3F, good outlets, best iced latte…"></textarea></section>
      ${linkButtons(p)}
    </div>`;
  patchDetail(store.get(p.id));
  detail.hidden = false;
  detail.classList.toggle("has-photo", Boolean(p.photo));
  document.body.classList.add("has-detail");
}

function patchDetail(mark: Mark) {
  const when = mark.vAt
    ? new Date(mark.vAt).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  $("#dvisit").setAttribute("aria-pressed", String(Boolean(mark.v)));
  setText($("#dvisit span"), mark.v ? (when ? `Visited ${when}` : "Visited") : "Mark visited");
  $("#dfav").setAttribute("aria-pressed", String(Boolean(mark.s)));
  $("#dfav").title = mark.s ? "Remove from favourites" : "Add to favourites";
  const note = $<HTMLTextAreaElement>("#dnote");
  if (noteFor !== selected && note.value !== (mark.note ?? "")) note.value = mark.note ?? "";
}

// ---------- notes ----------
let noteTimer: number | undefined;
let noteFor: string | null = null;
function flushNote() {
  const id = noteFor;
  if (!id) return;
  clearTimeout(noteTimer);
  noteFor = null;
  const value = $<HTMLTextAreaElement>("#dnote")?.value ?? "";
  if ((store.get(id).note ?? "") !== value) store.update(id, { note: value });
}

// ---------- render ----------
function select(id: string | null, opts: { fly?: boolean; scroll?: boolean } = {}) {
  if (selected !== id) {
    flushNote();
    if (selected) rows.get(selected)?.classList.remove("sel");
    selected = id;
    if (id) rows.get(id)?.classList.add("sel");
    renderDetail();
  }
  if (id && opts.fly) {
    if (campus) campus.flyTo(id);
    else pendingFlight = id;
  } else pendingFlight = null;
  if (listGroup !== group) renderList();
  else campus?.update(group, shown, selected);
  if (id && opts.scroll) rows.get(id)?.scrollIntoView({ block: "nearest" });
}

const toggleVisit = (id: string) => {
  const visited = !store.get(id).v;
  store.update(id, visited ? { v: true, vAt: new Date().toISOString() } : { v: false });
};

// ---------- events ----------
$("#groups").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".grp");
  if (!b) return;
  if (setGroup(b.dataset.g as GroupKey)) renderList();
});
$("#chips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".chip");
  if (!b || b.dataset.f === filter) return;
  $(`.chip[data-f="${filter}"]`)?.setAttribute("aria-pressed", "false");
  filter = b.dataset.f as Filter;
  b.setAttribute("aria-pressed", "true");
  saveUi();
  renderList();
});
$("#near").addEventListener("click", () => {
  sort = sort === "near" ? "number" : "near";
  $("#near").setAttribute("aria-pressed", String(sort === "near"));
  if (sort === "near" && !here) {
    locationBlocked = false;
    if (!campus?.locateMe()) {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => locationFound(coords.latitude, coords.longitude),
          locationError,
          { timeout: 10000 },
        );
      } else locationError();
    }
  }
  renderList();
});
let searchFrame = 0;
$<HTMLInputElement>("#q").addEventListener("input", (e) => {
  const next = (e.target as HTMLInputElement).value.trim().toLowerCase();
  if (query === next) return;
  query = next;
  if (searchFrame) return;
  searchFrame = requestAnimationFrame(() => {
    searchFrame = 0;
    renderList();
  });
});
list.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const row = target.closest<HTMLElement>(".row");
  if (!row) return;
  const id = row.dataset.id!;
  if (target.closest(".chk")) toggleVisit(id);
  else if (target.closest(".star")) store.update(id, { s: !store.get(id).s });
  else select(id, { fly: true });
});
detail.addEventListener(
  "error",
  (e) => {
    if (e.target instanceof HTMLImageElement) {
      e.target.hidden = true;
      detail.querySelector<HTMLElement>(".photo-fallback")!.hidden = false;
    }
  },
  true,
);
detail.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).id !== "dnote") return;
  noteFor = selected;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(flushNote, 700);
});
detail.addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).id === "dnote") flushNote();
});
detail.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t || !selected) return;
  if (t.id === "dclose") select(null);
  else if (t.id === "dvisit") toggleVisit(selected);
  else if (t.id === "dfav") store.update(selected, { s: !store.get(selected).s });
  else if (t.dataset.go) {
    const p = PLACE_BY_ID.get(t.dataset.go)!;
    setGroup(p.group);
    select(p.id, { fly: true, scroll: true });
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && selected && !dialog.open && document.activeElement?.id !== "dnote")
    select(null);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushNote();
});
window.addEventListener("pagehide", (event) => {
  flushNote();
  if (!event.persisted) campus?.destroy();
});

function locationError() {
  locationBlocked = true;
  if (sort === "near") renderList();
}

function locationFound(lat: number, lon: number) {
  here = { lat, lon };
  locationBlocked = false;
  if (sort === "near") renderList();
}

// ---------- sync key dialog ----------
const dialog = $<HTMLDialogElement>("#keydialog");
$("#sync").addEventListener("click", () => {
  $<HTMLInputElement>("#keyinput").value = "";
  $("#keyhelp").textContent = store.hasKey
    ? "This device is syncing. Enter a new key to replace it."
    : "Enter your sync key to save visits to your account and see them on every device.";
  dialog.showModal();
});
$("#keyform").addEventListener("submit", (e) => {
  e.preventDefault();
  const value = $<HTMLInputElement>("#keyinput").value;
  dialog.close();
  if (value.trim()) void store.setKey(value);
});
$("#keycancel").addEventListener("click", () => dialog.close());

initGroups();
initChips();
store.onStatus(renderSync);
renderSync();

progress.subscribeChanges(
  () => {
    renderProgress();
    renderCount(visible.size);
  },
  { includeInitialState: true },
);

visible.subscribeChanges(
  (changes) => {
    const membership: string[] = [];
    let reorder = false;
    const added: Place[] = [];
    for (const { type, value, previousValue } of changes) {
      const { id } = value;
      if (type === "delete") {
        shown.delete(id);
        membership.push(id);
        rows.get(id)?.remove();
      } else if (type === "insert") {
        shown.add(id);
        membership.push(id);
        added.push(PLACE_BY_ID.get(id)!);
        reorder = true;
      } else if (value.metres !== previousValue?.metres) {
        reorder = true;
      }
    }
    addRows(added);
    for (const { type, value } of changes) {
      if (type === "delete") continue;
      const row = rows.get(value.id)!;
      patchRow(row, PLACE_BY_ID.get(value.id)!, value);
      const label = row.querySelector(".dist");
      if (!value.near) label?.remove();
      else if (label) setText(label, distanceLabel(value.metres));
      else
        row.lastElementChild!.insertAdjacentHTML(
          "beforebegin",
          `<span class="dist">${distanceLabel(value.metres)}</span>`,
        );
    }
    renderEmpty();
    if (reorder) {
      let cursor = list.firstElementChild;
      for (const { id } of visible.toArray) {
        const row = rows.get(id)!;
        if (row === cursor) cursor = cursor.nextElementSibling;
        else list.insertBefore(row, cursor);
      }
    }
    renderCount(visible.size);
    if (membership.length) queueMapUpdate(membership);
  },
  { includeInitialState: true },
);

visited.subscribeChanges((changes) => {
  const visits: string[] = [];
  for (const { type, value } of changes) {
    if (type === "update") continue;
    const place = PLACE_BY_ID.get(value.id);
    if (!place) continue;
    visits.push(place.id);
    if (selected) {
      const chip = detail.querySelector(`[data-go="${CSS.escape(place.id)}"]`);
      if (chip?.firstElementChild)
        chip.firstElementChild.outerHTML = badge(place, type !== "delete");
    }
  }
  if (visits.length) queueMapUpdate(visits);
});
store.marks.subscribeChanges((changes) => {
  for (const { type, value } of changes) {
    if (value.id === selected) patchDetail(type === "delete" ? {} : value);
  }
});
renderList();
void store.sync();

function mapError(message: string) {
  const error = document.createElement("p");
  error.className = "map-error";
  error.setAttribute("role", "status");
  error.textContent = message;
  $("#map").append(error);
}

if (mapModule && token) {
  void mapModule
    .then(({ createMap }) => {
      campus = createMap($("#map"), token, store);
      campus.onPick((id) => {
        const place = PLACE_BY_ID.get(id);
        if (!place) return;
        setGroup(place.group);
        select(id, { scroll: true });
      });
      campus.onLocateError(locationError);
      campus.onLocate(locationFound);
      campus.update(group, shown, selected);
      if (pendingFlight) campus.flyTo(pendingFlight);
    })
    .catch(() => mapError("The map could not load."));
} else mapError("The map needs a Mapbox token (VITE_MAPBOX_TOKEN).");

void import("pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css").catch(() => {
  // The system fonts remain available if the font assets fail to load.
});

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const worker = new URL("/offline.js", location.href);
  worker.searchParams.append("asset", new URL(import.meta.url).pathname);
  const style = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
  if (style) worker.searchParams.append("asset", new URL(style.href).pathname);
  void navigator.serviceWorker.register(worker).catch(() => {
    // The app still works online if the browser blocks service workers.
  });
}
