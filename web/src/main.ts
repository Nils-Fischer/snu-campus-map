import "./style.css";
import {
  BUILDING_BY_NUMBER,
  BUILDING_TYPE,
  GROUP_BY_KEY,
  GROUPS,
  PLACE_BY_ID,
  PLACES,
  STATUS_LABEL,
  distanceMetres,
  kindLabel,
  type GroupKey,
  type Place,
} from "./data";
import { checkSvg, glyphSvg } from "./icons";
import { createMap } from "./map";
import { MarkStore, type SyncState } from "./store";

type Filter = "all" | "todo" | "done" | "fav";
type Sort = "number" | "near";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

const STAR =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg>';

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

const saveUi = () => {
  try {
    localStorage.setItem("gp-ui", JSON.stringify({ group, filter }));
  } catch {
    // Not important.
  }
};

const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
const campus = token ? createMap($("#map"), token, store) : null;
if (!campus)
  $("#map").innerHTML =
    '<p class="map-error">The map needs a Mapbox token (VITE_MAPBOX_TOKEN).</p>';

// ---------- filtering ----------
function matches(p: Place): boolean {
  const mark = store.get(p.id);
  if (filter === "todo" && mark.v) return false;
  if (filter === "done" && !mark.v) return false;
  if (filter === "fav" && !mark.s) return false;
  if (!query) return true;
  return [p.name, p.ko, p.en, p.n, p.n && `${p.n}동`, kindLabel(p), mark.note].some(
    (s) => s && s.toLowerCase().includes(query),
  );
}

const floorLabel = (f?: string) => (f ? (/^B/i.test(f) ? f.toUpperCase() : `${f}F`) : "");
const distanceLabel = (p: Place) => {
  if (!here) return "";
  const d = distanceMetres(here.lat, here.lon, p.lat, p.lon);
  return d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
};

/** Where a spot is, in campus shorthand: "63동 1F". */
const whereLabel = (p: Place) => [p.n && `${p.n}동`, floorLabel(p.f)].filter(Boolean).join(" ");

function visiblePlaces(): Place[] {
  const list = PLACES.filter((p) => p.group === group && matches(p));
  if (sort === "near" && here) {
    const { lat, lon } = here;
    list.sort(
      (a, b) => distanceMetres(lat, lon, a.lat, a.lon) - distanceMetres(lat, lon, b.lat, b.lon),
    );
  }
  return list;
}

/** The marker a place has on the map, so the list and the map share one look. */
function badge(p: Place, visited: boolean): string {
  if (p.kind === "building")
    return `<span class="plate${visited ? " done" : ""}">${visited ? checkSvg() : ""}${esc(p.n)}</span>`;
  return `<span class="poi${visited ? " done" : ""}">${visited ? checkSvg() : glyphSvg(p.glyph)}</span>`;
}

// ---------- header ----------
function renderGroups() {
  let done = 0;
  let total = 0;
  const tiles = GROUPS.map((g) => {
    const places = PLACES.filter((p) => p.group === g.key);
    const d = places.filter((p) => store.get(p.id).v).length;
    done += d;
    total += places.length;
    return `<button class="grp" type="button" style="--gc:${g.color}" data-g="${g.key}" aria-pressed="${g.key === group}">
      <span class="poi">${glyphSvg(g.glyph)}</span>
      <span class="gn"><b>${d}</b>/${places.length}</span>
      <span class="gl">${g.label}</span>
      <span class="bar"><i style="width:${(d / places.length) * 100}%"></i></span></button>`;
  }).join("");
  const stars = PLACES.filter((p) => store.get(p.id).s).length;
  const pct = Math.round((done / total) * 100);
  $("#groups").innerHTML =
    `<div class="total" style="--pct:${(done / total) * 100}%">
      <b>${pct}<small>%</small></b>
      <span>${done} of ${total}</span>
      <span>visited${stars ? `, ${stars} <span class="tstar" aria-label="favourites">★</span>` : ""}</span>
    </div>` + tiles;
}

const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["todo", "To visit"],
  ["done", "Visited"],
  ["fav", "Favourites"],
];
function renderChips() {
  $("#chips").innerHTML = FILTERS.map(
    ([k, l]) =>
      `<button class="chip" type="button" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`,
  ).join("");
  $("#near").setAttribute("aria-pressed", String(sort === "near"));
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
  el.textContent = SYNC_TEXT[store.state];
  el.dataset.state = store.state;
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

function renderList() {
  const g = GROUP_BY_KEY[group];
  const list = $("#list");
  list.style.setProperty("--gc", g.color);
  const places = visiblePlaces();
  const all = PLACES.filter((p) => p.group === group);
  const left = all.filter((p) => !store.get(p.id).v).length;
  const noun = g.label.toLowerCase();
  $("#count").textContent =
    places.length === all.length
      ? `${all.length} ${noun}, ${left ? `${left} to visit` : "all visited"}`
      : `${places.length} of ${all.length} ${noun}`;
  if (sort === "near" && !here)
    $("#count").textContent += locationBlocked
      ? ". Allow location access to sort by distance."
      : ". Finding your location…";
  if (!places.length) {
    const text =
      filter === "fav"
        ? "No favourites here yet. Star a place to keep it on your shortlist."
        : filter === "done"
          ? "Nothing checked off here yet. Tick a place after you visit it."
          : filter === "todo" && !query
            ? "You have visited every place in this group."
            : "No places match this search. Try the Korean name or the building number.";
    list.innerHTML = `<li class="empty">${text}</li>`;
  } else {
    list.innerHTML = places
      .map((p) => {
        const mark = store.get(p.id);
        const dist = sort === "near" ? distanceLabel(p) : "";
        return `<li class="row${mark.v ? " done" : ""}${selected === p.id ? " sel" : ""}" data-id="${esc(p.id)}">
        <button class="chk" type="button" aria-pressed="${Boolean(mark.v)}" aria-label="Visited: ${esc(p.name)}" title="${mark.v ? "Visited. Click to undo." : "Mark visited"}">${badge(p, Boolean(mark.v))}</button>
        <button class="main" type="button"><span class="nm">${esc(p.name)}</span><span class="sub">${rowSub(p)}</span></button>
        ${dist ? `<span class="dist">${dist}</span>` : ""}
        <button class="star" type="button" aria-pressed="${Boolean(mark.s)}" aria-label="Favourite: ${esc(p.name)}">${STAR}</button></li>`;
      })
      .join("");
  }
  campus?.update(group, new Set(places.map((p) => p.id)), selected);
}

// ---------- detail ----------
const EXTERNAL =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3H3.5A.5.5 0 0 0 3 3.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V10M9 3h4v4M13 3 7.5 8.5"/></svg>';
const PHONE =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 2.5 3.4 2.6c-.6.1-1 .6-.9 1.2.6 5 4.5 8.9 9.5 9.5.6.1 1.1-.3 1.2-.9l.1-1.8-2.6-1.1-1.3 1.3a7.6 7.6 0 0 1-3.6-3.6l1.3-1.3z"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';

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
  const el = $("#detail");
  const p = selected ? PLACE_BY_ID.get(selected) : undefined;
  if (!p) {
    el.hidden = true;
    document.body.classList.remove("has-detail");
    return;
  }
  const g = GROUP_BY_KEY[p.group];
  const mark = store.get(p.id);
  el.style.setProperty("--gc", g.color);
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
  const when = mark.vAt
    ? new Date(mark.vAt).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  el.innerHTML = `${p.photo ? `<img class="photo" src="${esc(p.photo)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
    <button class="x" id="dclose" type="button" aria-label="Close">${CLOSE}</button>
    <div class="d-body">
      <div class="d-top">
        <p class="kind">${esc(kind)}</p>
        <h2>${esc(p.name)}</h2>
        ${p.en && p.ko ? `<p class="ko">${esc(p.ko)}</p>` : ""}
      </div>
      <div class="acts">
        <button class="btn visit" id="dvisit" type="button" aria-pressed="${Boolean(mark.v)}">${checkSvg()}<span>${mark.v ? (when ? `Visited ${when}` : "Visited") : "Mark visited"}</span></button>
        <button class="btn fav" id="dfav" type="button" aria-pressed="${Boolean(mark.s)}" aria-label="Favourite" title="${mark.s ? "Remove from favourites" : "Add to favourites"}">${STAR}</button>
      </div>
      ${body}
      <section class="d-sec"><h3><label for="dnote">Your notes</label></h3>
      <textarea class="note" id="dnote" rows="3" placeholder="Quiet tables on 3F, good outlets, best iced latte…">${esc(mark.note ?? "")}</textarea></section>
      ${linkButtons(p)}
    </div>`;
  el.hidden = false;
  el.classList.toggle("has-photo", Boolean(p.photo));
  document.body.classList.add("has-detail");
}

// ---------- notes ----------
let noteTimer: number | undefined;
let noteFor: string | null = null;
function flushNote() {
  if (noteTimer === undefined || !noteFor) return;
  clearTimeout(noteTimer);
  noteTimer = undefined;
  const value = $<HTMLTextAreaElement>("#dnote")?.value ?? "";
  if ((store.get(noteFor).note ?? "") !== value) store.update(noteFor, { note: value });
}

// ---------- render ----------
function renderAll() {
  if (noteTimer !== undefined && noteFor !== selected) flushNote();
  renderGroups();
  renderList();
  renderSync();
  const typing = document.activeElement?.id === "dnote" && noteFor === selected;
  if (!typing) renderDetail();
}

function select(id: string | null, opts: { fly?: boolean; scroll?: boolean } = {}) {
  flushNote();
  selected = id;
  if (id && opts.fly) campus?.flyTo(id);
  renderAll();
  if (id && opts.scroll) {
    const row = [...document.querySelectorAll<HTMLElement>(".row")].find(
      (r) => r.dataset.id === id,
    );
    row?.scrollIntoView({ block: "nearest" });
  }
}

const toggleVisit = (id: string) => {
  const visited = !store.get(id).v;
  store.update(id, visited ? { v: true, vAt: new Date().toISOString() } : { v: false });
};

// ---------- events ----------
$("#groups").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".grp");
  if (!b) return;
  group = b.dataset.g as GroupKey;
  saveUi();
  renderAll();
});
$("#chips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".chip");
  if (!b) return;
  filter = b.dataset.f as Filter;
  saveUi();
  renderChips();
  renderAll();
});
$("#near").addEventListener("click", () => {
  sort = sort === "near" ? "number" : "near";
  if (sort === "near" && !here) {
    locationBlocked = false;
    campus?.locateMe();
  }
  renderChips();
  renderAll();
});
$<HTMLInputElement>("#q").addEventListener("input", (e) => {
  query = (e.target as HTMLInputElement).value.trim().toLowerCase();
  renderAll();
});
$("#list").addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const row = target.closest<HTMLElement>(".row");
  if (!row) return;
  const id = row.dataset.id!;
  if (target.closest(".chk")) toggleVisit(id);
  else if (target.closest(".star")) store.update(id, { s: !store.get(id).s });
  else select(id, { fly: true });
});
$("#detail").addEventListener("input", (e) => {
  if ((e.target as HTMLElement).id !== "dnote") return;
  noteFor = selected;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(flushNote, 700);
});
$("#detail").addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).id === "dnote") flushNote();
});
$("#detail").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t || !selected) return;
  if (t.id === "dclose") select(null);
  else if (t.id === "dvisit") toggleVisit(selected);
  else if (t.id === "dfav") store.update(selected, { s: !store.get(selected).s });
  else if (t.dataset.go) {
    const p = PLACE_BY_ID.get(t.dataset.go)!;
    group = p.group;
    saveUi();
    select(p.id, { fly: true, scroll: true });
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && selected && document.activeElement?.id !== "dnote") select(null);
});

campus?.onPick((id) => {
  const p = PLACE_BY_ID.get(id)!;
  if (p.group !== group) {
    group = p.group;
    saveUi();
  }
  select(id, { scroll: true });
});
campus?.onLocateError(() => {
  locationBlocked = true;
  renderList();
});
campus?.onLocate((lat, lon) => {
  here = { lat, lon };
  locationBlocked = false;
  if (sort === "near") renderList();
});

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

store.subscribe(renderAll);
renderChips();
renderAll();
void store.sync();
