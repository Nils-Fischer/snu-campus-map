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
import { DAY_LABEL, currentRow, openStatus, splitRanges, type DayKey } from "./hours";
import { checkSvg, glyphSvg } from "./icons";
import { bindKeys, holdKeys } from "./keys";
import type { CampusMap } from "./map";
import { PhotoStore, photoUrl } from "./photos";
import { Sheet, type Detent } from "./sheet";
import { MarkStore, type Account, type Mark, type SyncState } from "./store";
import { readUrl, viewHref } from "./url";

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
const photos = new PhotoStore();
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
// A link wins over the saved view. Only a change the user makes is saved.
const initial = readUrl(new URL(location.href));
let group: GroupKey = initial.place
  ? PLACE_BY_ID.get(initial.place)!.group
  : (initial.group ?? (ui.group && GROUP_BY_KEY[ui.group] ? ui.group : "b"));
let filter: Filter = initial.filter ?? ui.filter ?? "all";
let sort: Sort = "number";
let query = initial.query?.toLowerCase() ?? "";
let selected: string | null = null;
/** The row the keyboard is on. The map shows its pin while no place is open. */
let cursor: string | null = null;
let here: { lat: number; lon: number } | null = null;
let locationBlocked = false;
const { visible, progress, visited, setView } = checklistQueries(store.marks, {
  group,
  filter,
  query,
  here,
});

const search = $<HTMLInputElement>("#q");
if (initial.query) search.value = initial.query;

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

/** Where a spot is: "Building 63, 1F". */
const whereLabel = (p: Place) =>
  [p.n && `Building ${p.n}`, floorLabel(p.f)].filter(Boolean).join(", ");

/** The marker a place has on the map, so the list and the map share one look. */
function badge(p: Place, visited: boolean): string {
  if (p.kind === "building")
    return `<span class="plate${visited ? " done" : ""}">${visited ? checkSvg() : ""}${esc(p.n)}</span>`;
  return `<span class="poi${visited ? " done" : ""}">${visited ? checkSvg() : glyphSvg(p.glyph)}</span>`;
}

// ---------- header ----------
function initGroups() {
  $("#groups").innerHTML = GROUPS.map((g) => {
    return `<button class="grp" type="button" style="--gc:${g.color}" data-g="${g.key}" aria-pressed="${g.key === group}">
      <span class="poi">${glyphSvg(g.glyph)}</span>
      <span class="gl">${g.label}</span>
      <span class="gn"><b></b>/<span></span></span></button>`;
  }).join("");
  // The passport ring: one arc per group, filled as you visit its places.
  // A thin one rings the profile button; a larger one heads the account popover.
  $("#pring").innerHTML = passportRing(22);
  $("#ring").innerHTML = passportRing(20) + '<text x="24" y="24" class="r-pct"></text>';
  $("#acc-groups").innerHTML = GROUPS.map(
    (g) =>
      `<li style="--gc:${g.color}" data-g="${g.key}"><span class="ag-dot"></span><span class="ag-l">${g.label}</span><span class="ag-n"></span></li>`,
  ).join("");
  renderProgress();
}

const SEG = 100;
const GAP = 9;
function passportRing(r: number) {
  const total = SEG * GROUPS.length;
  return GROUPS.map((g, i) => {
    const attrs = `cx="24" cy="24" r="${r}" pathLength="${total}" style="--gc:${g.color}" stroke-dashoffset="${-(i * SEG + GAP / 2)}"`;
    return (
      `<circle class="r-track" ${attrs} stroke-dasharray="${SEG - GAP} ${total}"/>` +
      `<circle class="r-fill" data-g="${g.key}" ${attrs} stroke-dasharray="0 ${total}"/>`
    );
  }).join("");
}

/** Overall progress, for the profile button's name. */
let progressText = "";
function renderProgress() {
  let done = 0;
  let stars = 0;
  for (const { group: key, total, visited, stars: favourites } of progress.toArray) {
    done += visited;
    stars += favourites;
    const button = $(`.grp[data-g="${key}"]`);
    setText(button.querySelector(".gn b")!, String(visited));
    setText(button.querySelector(".gn span")!, String(total));
    button.style.setProperty("--p", `${(visited / total) * 100}%`);
    button.setAttribute("aria-label", `${GROUP_BY_KEY[key].label}, ${visited} of ${total} visited`);
    const length = total ? ((SEG - GAP) * visited) / total : 0;
    for (const arc of document.querySelectorAll(`.r-fill[data-g="${key}"]`))
      arc.setAttribute("stroke-dasharray", `${length.toFixed(2)} ${SEG * GROUPS.length}`);
    setText($(`#acc-groups [data-g="${key}"] .ag-n`), `${visited}/${total}`);
  }
  const percent = Math.round((done / PLACES.length) * 100);
  setText($("#ring .r-pct"), `${percent}%`);
  const text = `${done} of ${PLACES.length} visited${stars ? `, ${stars} <span class="tstar" aria-label="favourites">★</span>` : ""}`;
  if ($("#total").innerHTML !== text) $("#total").innerHTML = text;
  progressText = `${done} of ${PLACES.length} visited${stars ? `, ${stars} ${stars === 1 ? "favourite" : "favourites"}` : ""}`;
  renderProfileLabel();
}

function setGroup(next: GroupKey) {
  if (next === group) return false;
  $(`.grp[data-g="${group}"]`).setAttribute("aria-pressed", "false");
  group = next;
  $(`.grp[data-g="${group}"]`).setAttribute("aria-pressed", "true");
  saveUi();
  revealGroup();
  commitUrl("replace");
  return true;
}

/** Scroll the group row sideways so the selected pill is in view. */
function revealGroup(smooth = true) {
  const row = $("#groups");
  const pill = $(`.grp[data-g="${group}"]`);
  const pad = 16;
  const left = pill.offsetLeft - pad;
  const right = pill.offsetLeft + pill.offsetWidth + pad - row.clientWidth;
  const target = Math.min(Math.max(row.scrollLeft, right), left);
  if (target === row.scrollLeft) return;
  const motion = smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.scrollTo({ left: target, behavior: motion ? "smooth" : "auto" });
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
};
const PERSON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="4.2"/><path d="M3.8 20.2c.9-4 4.1-6.4 8.2-6.4s7.3 2.4 8.2 6.4c.1.5-.3.8-.8.8H4.6c-.5 0-.9-.3-.8-.8z"/></svg>';

/** The Google photo, or the first letter of the name when there is none or it fails. */
function avatarHtml(account: Account | null) {
  if (!account) return PERSON;
  const [first] = new Intl.Segmenter().segment((account.name || account.email).trim());
  const initial = esc(first?.segment.toUpperCase() ?? "?");
  const image = account.image
    ? `<img src="${esc(account.image)}" alt="" referrerpolicy="no-referrer" decoding="async">`
    : "";
  return `${image}<span class="initial">${initial}</span>`;
}

let photosFor: string | null = null;
let avatarFor: string | undefined;
function renderSync() {
  const account = store.account;
  const key = account ? `${account.id}|${account.image ?? ""}|${account.name}` : "";
  if (key !== avatarFor) {
    avatarFor = key;
    for (const el of [$("#avatar"), $("#acc-avatar")]) {
      el.innerHTML = avatarHtml(account);
      el.dataset.kind = account ? (account.image ? "photo" : "initial") : "person";
    }
    setText($("#acc-name"), account?.name || account?.email || "");
    setText($("#acc-email"), account?.name ? account.email : "");
  }
  $("#acc-user").hidden = !account;
  $("#acc-signin").hidden = Boolean(account);
  $("#signout").hidden = !account;
  // Sync shows only when it fails. When it works, nothing tells you so.
  const failing = Boolean(account) && store.state === "offline";
  $("#sync-dot").hidden = !failing;
  $("#acc-sync").hidden = !failing;
  setText($("#acc-sync"), failing ? SYNC_TEXT.offline : "");
  renderProfileLabel();
  if (account && photosFor !== account.id && store.state === "synced") {
    photosFor = account.id;
    void photos.load();
  }
  renderPhotos();
}

function renderProfileLabel() {
  const account = store.account;
  const who = account ? `Account ${account.name || account.email}` : "Not signed in";
  const offline = account && store.state === "offline" ? ". Offline, changes sync later" : "";
  const label = `Passport, ${progressText}. ${who}${offline}`;
  const button = $("#profile");
  if (button.getAttribute("aria-label") !== label) {
    button.setAttribute("aria-label", label);
    button.title = label;
  }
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
  else if (p.kind === "spot") {
    const open = openStatus(p);
    if (open) parts.unshift(`<span class="ost" data-tone="${open.tone}">${open.short}</span>`);
  }
  return parts.join("");
}

/** Keep "Open" and "Closed" current while the page stays open. */
function refreshOpenStatus() {
  for (const [id, row] of rows) {
    const label = row.querySelector<HTMLElement>(".ost");
    if (!label) continue;
    const open = openStatus(PLACE_BY_ID.get(id)!);
    if (!open) continue;
    label.dataset.tone = open.tone;
    setText(label, open.short);
  }
  const p = selected ? PLACE_BY_ID.get(selected) : undefined;
  const line = detail.querySelector<HTMLElement>(".d-open");
  const open = p && openStatus(p);
  if (line && open) {
    line.dataset.tone = open.tone;
    setText(line, open.text);
  }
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
    campus?.update(group, shown, selected ?? cursor, [...changedMapIds]);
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
const CAMERA =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.4-2h6.2l1.4 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.4"/></svg>';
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

/** Google Places photos must name their author. SNU map photos need no credit. */
function photoCredit(p: Place): string {
  if (!p.pa) return "";
  const author = p.pu
    ? `<a href="${esc(p.pu)}" target="_blank" rel="noopener">${esc(p.pa)}</a>`
    : esc(p.pa);
  return `<span class="photo-credit">Photo: ${author} · Google</span>`;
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
      : `${kindLabel(p)}${where ? ` in ${where.replace(/^Building/, "building")}` : ""}`;

  let body = "";
  if (p.st) body += `<p class="warn">${esc(STATUS_LABEL[p.st] ?? p.st)}. Check before you go.</p>`;
  if (p.t === "storage_building" || p.t === "utility_building")
    body += `<p class="warn">Storage or utility building. Students may not be allowed inside.</p>`;
  const note = p.note ?? p.hn;
  const open = openStatus(p);
  const now = currentRow(p);
  const days = (hours: Partial<Record<DayKey, string>> | undefined, vacation: boolean): string =>
    (["wd", "sa", "su"] as DayKey[])
      .filter((key) => hours?.[key])
      .map((key) => {
        const today = key === now.key && vacation === now.vacation;
        return `<div class="h-row${today ? " today" : ""}"><dt>${DAY_LABEL[key]}${today ? '<span class="vh">, today</span>' : ""}</dt><dd>${splitRanges(
          hours![key]!,
        )
          .map((range) => `<span>${esc(range)}</span>`)
          .join("")}</dd></div>`;
      })
      .join("");
  const regular = days(p, false);
  const vacation = days(p.vac, true);
  if (regular || vacation || note || p.seats) {
    body += `<section class="d-sec"><h3>Listed hours</h3><div class="hours-card">
      ${open ? `<p class="h-status" data-tone="${open.tone}">${esc(open.text)}</p>` : ""}
      ${regular ? `<dl class="hours">${regular}</dl>` : ""}
      ${vacation ? `<p class="h-sub">During vacations</p><dl class="hours">${vacation}</dl>` : ""}
      ${note ? `<p class="h-note">${esc(note)}</p>` : ""}
      ${p.seats ? `<dl class="hours h-seats"><div class="h-row"><dt>Seats</dt><dd>${p.seats}</dd></div></dl>` : ""}
    </div></section>`;
  }
  const chip = (s: Place, text: string) =>
    `<button type="button" data-go="${esc(s.id)}" style="--gc:${GROUP_BY_KEY[s.group].color}">${badge(s, Boolean(store.get(s.id).v))}<span>${esc(text)}</span></button>`;
  if (p.kind === "building") {
    const inside = PLACES.filter((s) => s.kind === "spot" && s.n === p.n);
    if (inside.length)
      body += `<section class="d-sec"><h3>Inside building ${esc(p.n)}</h3><div class="inside">${inside
        .map((s) => chip(s, s.name))
        .join("")}</div></section>`;
  } else {
    const b = p.n ? BUILDING_BY_NUMBER.get(p.n) : undefined;
    if (b)
      body += `<section class="d-sec"><h3>Building</h3><div class="inside">${chip(b, b.name)}</div></section>`;
  }
  // A spot without its own photo borrows its building's photo, labelled as such.
  const building = p.kind === "spot" && p.n ? BUILDING_BY_NUMBER.get(p.n) : undefined;
  const borrowed = !p.photo && building?.photo ? building : undefined;
  const photoFile = p.photo ?? borrowed?.photo;
  const photo = photoFile ? `/photos/${encodeURIComponent(photoFile)}` : "";
  detail.innerHTML = `<header class="d-head" data-sheet-handle data-sheet-peek>
      <div class="d-top">
        <h2 id="dtitle" tabindex="-1">${esc(p.name)}</h2>
        ${p.en && p.ko ? `<p class="ko" lang="ko">${esc(p.ko)}</p>` : ""}
        <p class="kind">${esc(kind)}</p>
        ${open ? `<p class="d-open" data-tone="${open.tone}">${esc(open.text)}</p>` : ""}
      </div>
      <button class="x" id="dclose" type="button" aria-label="Close">${CLOSE}</button>
    </header>
    <div class="scroll" data-sheet-scroll>
    <div class="d-body">
      <div class="acts">
        <button class="btn visit" id="dvisit" type="button">${checkSvg()}<span></span></button>
        <button class="btn fav" id="dfav" type="button" aria-label="Favourite">${STAR}<span>Favourite</span></button>
      </div>
      <section class="shots" id="dphotos" aria-label="Your photos" hidden></section>
      ${
        photo
          ? `<div class="photo">
    <img src="${photo}-480.webp" srcset="${photo}-480.webp 480w, ${photo}-768.webp 768w" sizes="(max-width: 760px) calc(100vw - 32px), 352px" width="480" height="270" alt="" loading="lazy" decoding="async">
    <span class="photo-fallback" hidden>Photo unavailable</span>
    ${borrowed ? `<span class="photo-label">Building ${esc(borrowed.n)}</span>` : photoCredit(p)}
  </div>`
          : ""
      }
      ${body}
      <section class="d-sec"><h3><label for="dnote">Your notes</label></h3>
      <textarea class="note" id="dnote" rows="3" maxlength="4000" placeholder="Quiet tables on 3F, good outlets, best iced latte…"></textarea></section>
      ${linkButtons(p)}
    </div>
    </div>`;
  photosKey = "";
  patchDetail(store.get(p.id));
  detail.hidden = false;
  detail.classList.toggle("has-photo", Boolean(p.photo));
  document.body.classList.add("has-detail");
}

/** The user's own photos of the open place, with a button to add more. */
let photosKey = "";
function renderPhotos() {
  const section = detail.querySelector<HTMLElement>("#dphotos");
  const id = selected;
  if (!section || !id) return;
  const list = photos.forPlace(id);
  const busy = photos.uploading.get(id) ?? 0;
  const error = photos.errors.get(id) ?? "";
  const show = store.signedIn && Boolean(store.get(id).v || list.length || busy || error);
  const key = [id, show, busy, error, ...list.map((p) => p.id)].join("|");
  if (key === photosKey && section.isConnected) return;
  photosKey = key;
  section.hidden = !show;
  if (!show) {
    section.replaceChildren();
    return;
  }
  const date = (at: string) =>
    new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const tiles = list
    .map(
      (p) => `<div class="shot" style="aspect-ratio:${p.w}/${p.h}">
      <a href="${photoUrl(p)}" target="_blank" rel="noopener"><img src="${photoUrl(p)}" width="${p.w}" height="${p.h}" alt="Your photo from ${esc(date(p.at))}" loading="lazy" decoding="async"></a>
      <button class="shot-x" type="button" data-del="${esc(p.id)}" aria-label="Delete photo from ${esc(date(p.at))}">${CLOSE}</button></div>`,
    )
    .join("");
  section.innerHTML = `<div class="shot-row">${tiles}
    <button class="shot-add" type="button" id="daddphoto"${busy ? ' aria-busy="true"' : ""}>${CAMERA}<span>${
      busy ? `Uploading ${busy}…` : list.length ? "Add" : "Add photos"
    }</span></button></div>
    ${error ? `<p class="shot-err" role="status">${esc(error)}</p>` : ""}
    <input type="file" id="dphotoinput" accept="image/*" multiple hidden>`;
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
  renderPhotos();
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

// ---------- sheet ----------
// Phones: a bottom sheet over the map. Wider screens: the same element is a floating card.
const browse = $("#browse");
const browseScroll = $("#browse-scroll");
const grabber = $("#grabber");
let listScroll = 0;
let detentBeforeDetail: Detent | null = null;
const GRABBER_LABEL: Record<Detent, string> = {
  collapsed: "Expand panel",
  medium: "Expand panel to full height",
  large: "Collapse panel",
};
const sheet = new Sheet($("#sheet"), {
  onMove: (visible) =>
    document.documentElement.style.setProperty("--sheet-visible", `${Math.round(visible)}px`),
  onDetent: (detent) => grabber.setAttribute("aria-label", GRABBER_LABEL[detent]),
});
grabber.setAttribute("aria-label", GRABBER_LABEL[sheet.detent]);
grabber.addEventListener("click", () =>
  sheet.detent === "large" ? sheet.snap("collapsed") : sheet.nudge(1),
);
grabber.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  e.preventDefault();
  sheet.nudge(e.key === "ArrowUp" ? 1 : -1);
});

$("#sheet").addEventListener(
  "scroll",
  (e) => {
    const scroller = e.target as HTMLElement;
    if (!scroller.matches?.("[data-sheet-scroll]")) return;
    scroller.closest(".view")?.classList.toggle("scrolled", scroller.scrollTop > 0);
  },
  { capture: true, passive: true },
);

/** The part of the map that the panel does not cover, so a place we fly to stays in view. */
function mapPadding() {
  if (sheet.isMobile)
    return {
      top: 0,
      right: 0,
      left: 0,
      bottom: Math.min(sheet.visibleAt(), sheet.visibleAt("medium")),
    };
  return { top: 0, right: 0, bottom: 0, left: $("#sheet").getBoundingClientRect().right };
}

/** Swap between the list and a place. The list keeps its scroll position. */
function showPlace(open: boolean, previous: string | null) {
  if (open === browse.hidden) {
    sheet.layout();
    return;
  }
  if (open) {
    listScroll = browseScroll.scrollTop;
    browse.hidden = true;
    sheet.layout();
    detentBeforeDetail = sheet.detent;
    if (sheet.detent === "collapsed") sheet.snap("medium");
  } else {
    const hadFocus =
      detail.contains(document.activeElement) || document.activeElement === document.body;
    browse.hidden = false;
    browseScroll.scrollTop = listScroll;
    sheet.layout();
    if (detentBeforeDetail) sheet.snap(detentBeforeDetail);
    detentBeforeDetail = null;
    if (hadFocus && previous)
      rows.get(previous)?.querySelector<HTMLElement>(".main")?.focus({ preventScroll: true });
  }
}

// ---------- render ----------
function select(
  id: string | null,
  opts: { fly?: boolean; scroll?: boolean; history?: boolean } = {},
) {
  if (selected !== id) {
    const previous = selected;
    flushNote();
    if (selected) rows.get(selected)?.classList.remove("sel");
    selected = id;
    if (id) {
      rows.get(id)?.classList.add("sel");
      cursor = id;
    }
    renderDetail();
    showPlace(Boolean(id), previous);
    if (id) $("#dtitle").focus({ preventScroll: true });
    document.title = id ? `${PLACE_BY_ID.get(id)!.name} · Gwanak Passport` : "Gwanak Passport";
    if (opts.history !== false) {
      // Opening a place from the list adds a history entry, so Back closes it.
      if (!previous) commitUrl("push");
      else if (!id && history.state?.detail) history.back();
      else commitUrl("replace");
    }
  }
  if (id && opts.fly) {
    if (campus) campus.flyTo(id, mapPadding());
    else pendingFlight = id;
  } else pendingFlight = null;
  if (listGroup !== group) renderList();
  else campus?.update(group, shown, selected ?? cursor);
  if (id && opts.scroll) rows.get(id)?.scrollIntoView({ block: "nearest" });
}

/** True while the app follows Back or Forward, so it does not write the address itself. */
let restoring = false;
/** Write the view to the address bar. */
function commitUrl(mode: "push" | "replace") {
  if (restoring) return;
  const href = viewHref({ place: selected, group, filter, query: search.value.trim() });
  if (href === location.pathname + location.search) return;
  if (mode === "push") history.pushState({ detail: true }, "", href);
  else history.replaceState(history.state, "", href);
}

const toggleVisit = (id: string) => {
  const visited = !store.get(id).v;
  store.update(id, visited ? { v: true, vAt: new Date().toISOString() } : { v: false });
};

// ---------- events ----------
// A mouse wheel scrolls the group row sideways while it can still move.
$("#groups").addEventListener(
  "wheel",
  (e) => {
    const row = e.currentTarget as HTMLElement;
    if (e.deltaX || !e.deltaY || e.ctrlKey) return;
    const max = row.scrollWidth - row.clientWidth;
    if ((e.deltaY > 0 && row.scrollLeft < max - 1) || (e.deltaY < 0 && row.scrollLeft > 0)) {
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    }
  },
  { passive: false },
);
$("#groups").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".grp");
  if (!b) return;
  if (setGroup(b.dataset.g as GroupKey)) renderList();
});
function setFilter(next: Filter) {
  if (next === filter) return;
  $(`.chip[data-f="${filter}"]`)?.setAttribute("aria-pressed", "false");
  filter = next;
  $(`.chip[data-f="${filter}"]`)?.setAttribute("aria-pressed", "true");
  saveUi();
  renderList();
  commitUrl("replace");
}
$("#chips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".chip");
  if (b) setFilter(b.dataset.f as Filter);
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
search.addEventListener("focus", () => {
  if (sheet.isMobile && sheet.detent !== "large") sheet.snap("large");
});
search.addEventListener("keydown", (e) => {
  // The keyboard's search key closes the keyboard, so the results are in view.
  if (e.key === "Enter") search.blur();
});
$<HTMLInputElement>("#q").addEventListener("input", (e) => {
  const next = (e.target as HTMLInputElement).value.trim().toLowerCase();
  if (query === next) return;
  query = next;
  if (searchFrame) return;
  searchFrame = requestAnimationFrame(() => {
    searchFrame = 0;
    renderList();
    if (!selected) commitUrl("replace");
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
detail.addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (input.id !== "dphotoinput" || !selected || !input.files?.length) return;
  void photos.add(selected, [...input.files]);
  input.value = "";
});
photos.onChange((place) => {
  if (!place || place === selected) renderPhotos();
});
detail.addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).id === "dnote") flushNote();
});
detail.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t || !selected) return;
  if (t.id === "dclose") select(null);
  else if (t.id === "daddphoto") $<HTMLInputElement>("#dphotoinput").click();
  else if (t.dataset.del) {
    const photo = photos.forPlace(selected).find((p) => p.id === t.dataset.del);
    if (photo && confirm("Delete this photo?")) void photos.remove(photo);
  } else if (t.id === "dvisit") toggleVisit(selected);
  else if (t.id === "dfav") store.update(selected, { s: !store.get(selected).s });
  else if (t.dataset.go) {
    const p = PLACE_BY_ID.get(t.dataset.go)!;
    setGroup(p.group);
    select(p.id, { fly: true, scroll: true });
  }
});
window.addEventListener("popstate", () => {
  const { place } = readUrl(new URL(location.href));
  restoring = true;
  try {
    if (place) setGroup(PLACE_BY_ID.get(place)!.group);
    select(place, { fly: Boolean(place), scroll: true });
  } finally {
    restoring = false;
  }
  // The list keeps its current group, filter and search.
  commitUrl("replace");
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

// ---------- account ----------
// The profile button opens a popover. The browser closes it on Escape or a click outside.
const profile = $<HTMLButtonElement>("#profile");
const account = $("#account");
let releaseKeys: (() => void) | undefined;
account.addEventListener("toggle", (e) => {
  const open = (e as ToggleEvent).newState === "open";
  profile.setAttribute("aria-expanded", String(open));
  if (open) {
    // The app's shortcuts wait, so Escape closes only the popover.
    releaseKeys ??= holdKeys("account");
    return;
  }
  releaseKeys?.();
  releaseKeys = undefined;
  $("#acc-err").hidden = true;
  const active = document.activeElement;
  if (!active || active === document.body || account.contains(active))
    profile.focus({ preventScroll: true });
});
// A Google photo that fails to load gives way to the initial.
for (const el of [$("#avatar"), $("#acc-avatar")])
  el.addEventListener(
    "error",
    (e) => {
      if (!(e.target instanceof HTMLImageElement)) return;
      e.target.remove();
      el.dataset.kind = "initial";
    },
    true,
  );

function accountError(text: string) {
  setText($("#acc-err"), text);
  $("#acc-err").hidden = false;
}
$("#signin").addEventListener("click", (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  button.disabled = true;
  $("#acc-err").hidden = true;
  flushNote();
  store.signIn().catch(() => {
    button.disabled = false;
    accountError("Could not start sign-in. Check your connection and try again.");
  });
});
$("#signout").addEventListener("click", async (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  if (store.unsaved && !confirm("Some changes have not synced yet. Sign out and lose them?"))
    return;
  button.disabled = true;
  try {
    flushNote();
    await store.signOut();
    location.reload();
  } catch {
    accountError("Could not sign out. Check your connection.");
    button.disabled = false;
  }
});

// ---------- keyboard ----------
function rowIds() {
  return [...list.querySelectorAll<HTMLElement>(".row")].map((row) => row.dataset.id!);
}

function moveCursor(id: string | null) {
  if (cursor === id) return;
  cursor = id;
  queueMapUpdate();
  if (id && !selected && campus) campus.reveal(id, mapPadding());
}

/** Put the keyboard on a row: focus it, scroll it into view, and show it on the map. */
function focusRow(id: string) {
  const row = rows.get(id);
  if (!row) return;
  if (sheet.isMobile && sheet.detent === "collapsed") sheet.snap("medium");
  row.querySelector<HTMLElement>(".main")!.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

// Tab and clicks move the cursor too, so the keyboard continues from the row in focus.
list.addEventListener("focusin", (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".row");
  if (row) moveCursor(row.dataset.id!);
});

// The map pans with the arrow keys and zooms with + and -, so keep those keys there.
$("#map").addEventListener("keydown", (e) => {
  if (/^(Arrow|[-+=]$)/.test(e.key)) e.stopPropagation();
});

const current = () => selected ?? cursor;

bindKeys(
  {
    focusSearch(text) {
      if (text !== undefined) {
        if (selected) select(null);
        search.value = text;
        search.dispatchEvent(new Event("input", { bubbles: true }));
      }
      search.focus();
      if (text === undefined) search.select();
    },
    escape() {
      const active = document.activeElement as HTMLElement | null;
      if (active?.id === "dnote") active.blur();
      else if (selected) select(null);
      else if (cursor) {
        active?.blur();
        moveCursor(null);
      }
    },
    step(delta) {
      const ids = rowIds();
      if (!ids.length) return;
      const from = current();
      const index = from ? ids.indexOf(from) : -1;
      const next =
        index < 0
          ? ids[delta > 0 ? 0 : ids.length - 1]
          : ids[Math.min(Math.max(index + delta, 0), ids.length - 1)];
      if (selected) select(next, { fly: true, scroll: true });
      else focusRow(next);
    },
    open() {
      if (!selected && cursor && rows.get(cursor)?.isConnected)
        select(cursor, { fly: true, scroll: true });
    },
    back() {
      if (selected) select(null);
    },
    toggleVisit() {
      const id = current();
      if (id) toggleVisit(id);
    },
    toggleStar() {
      const id = current();
      if (id) store.update(id, { s: !store.get(id).s });
    },
    focusNote() {
      $<HTMLTextAreaElement>("#dnote")?.focus();
    },
    stepGroup(delta) {
      const index = GROUPS.findIndex((g) => g.key === group);
      const next = GROUPS[(index + delta + GROUPS.length) % GROUPS.length];
      if (selected) select(null);
      if (setGroup(next.key)) renderList();
    },
    goGroup(index) {
      const next = GROUPS[index];
      if (!next) return;
      if (selected) select(null);
      if (setGroup(next.key)) renderList();
    },
    setFilter(next) {
      if (selected) select(null);
      setFilter(next);
    },
    toggleNear() {
      $("#near").click();
    },
    toggleMapFocus() {
      if (!campus) return;
      if ($("#map").contains(document.activeElement)) {
        if (selected) $("#dtitle").focus();
        else if (cursor && rows.get(cursor)?.isConnected) focusRow(cursor);
        else search.focus();
      } else campus.focus();
    },
    center() {
      const id = current();
      if (id) {
        if (campus) campus.flyTo(id, mapPadding());
        else pendingFlight = id;
      }
    },
    locate() {
      campus?.locateMe();
    },
  },
  search,
  $<HTMLDialogElement>("#keys"),
  GROUPS.map((g) => g.label),
);

initGroups();
initChips();
revealGroup(false);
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
    // A changed place can leave the list and come back. Keep the keyboard focus on it.
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const focusedRow = focused?.closest<HTMLElement>(".row")?.dataset.id;
    const focusedAt = focusedRow ? rowIds().indexOf(focusedRow) : -1;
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
    if (focused instanceof HTMLElement && document.activeElement !== focused) {
      if (focused.isConnected) focused.focus({ preventScroll: true });
      else if (focusedAt >= 0) {
        // The place left the list, so the next one takes its place under the keyboard.
        const ids = rowIds();
        if (ids.length) focusRow(ids[Math.min(focusedAt, ids.length - 1)]);
      }
    }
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
if (initial.place) select(initial.place, { fly: true, scroll: true, history: false });
commitUrl("replace");
sheet.layout();
setInterval(refreshOpenStatus, 60_000);
void document.fonts?.ready.then(() => sheet.layout());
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
      campus = createMap($("#map"), token, store, mapPadding());
      campus.onPick((id) => {
        const place = PLACE_BY_ID.get(id);
        if (!place) return;
        setGroup(place.group);
        select(id, { scroll: true });
      });
      campus.onLocateError(locationError);
      campus.onLocate(locationFound);
      campus.update(group, shown, selected ?? cursor);
      if (pendingFlight) campus.flyTo(pendingFlight, mapPadding());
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
