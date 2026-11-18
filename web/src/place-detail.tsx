import { For, Show, createMemo, createSignal } from "solid-js";
import { whereLabel, type Marks } from "./checklist";
import {
  BUILDING_BY_NUMBER,
  GROUP_BY_KEY,
  PLACES,
  STATUS_LABEL,
  kindLabel,
  type Place,
} from "./data";
import { currentRow, DAY_LABEL, openStatus, splitRanges, type DayKey } from "./hours";
import { photoUrl, type Photo } from "./photos";
import { Badge, Check, Close, Star } from "./visuals";

const DAYS: DayKey[] = ["wd", "sa", "su"];

function HoursRows(props: { hours: Partial<Record<DayKey, string>>; today?: DayKey }) {
  return (
    <dl class="hours">
      <For each={DAYS.filter((day) => props.hours[day])}>
        {(day) => (
          <div class={["h-row", { today: day === props.today }]}>
            <dt>
              {DAY_LABEL[day]}
              <Show when={day === props.today}>
                <span class="vh">, today</span>
              </Show>
            </dt>
            <dd>
              <For each={splitRanges(props.hours[day]!)}>{(range) => <span>{range}</span>}</For>
            </dd>
          </div>
        )}
      </For>
    </dl>
  );
}

function External() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3H3.5A.5.5 0 0 0 3 3.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V10M9 3h4v4M13 3 7.5 8.5" />
    </svg>
  );
}

function PlaceLinks({ place }: { place: Place }) {
  const name = place.ko || place.name;
  const naver = encodeURIComponent((place.n ? `서울대 ${place.n}동 ` : "서울대 ") + name);
  return (
    <div class="links">
      <a
        href={`https://map.kakao.com/link/map/${encodeURIComponent(name)},${place.lat},${place.lon}`}
        target="_blank"
        rel="noopener"
      >
        Kakao Map
        <External />
      </a>
      <a href={`https://map.naver.com/p/search/${naver}`} target="_blank" rel="noopener">
        Naver Map
        <External />
      </a>
      <Show when={place.web}>
        <a href={place.web} target="_blank" rel="noopener">
          Website
          <External />
        </a>
      </Show>
      <Show when={place.phone}>
        <a href={`tel:${place.phone?.replace(/[^\d+]/g, "")}`}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5.2 2.5 3.4 2.6c-.6.1-1 .6-.9 1.2.6 5 4.5 8.9 9.5 9.5.6.1 1.1-.3 1.2-.9l.1-1.8-2.6-1.1-1.3 1.3a7.6 7.6 0 0 1-3.6-3.6l1.3-1.3z" />
          </svg>
          {place.phone}
        </a>
      </Show>
    </div>
  );
}

function ListedPhoto({ place, borrowed }: { place: Place; borrowed?: Place }) {
  const photo = `/photos/${encodeURIComponent((place.photo ?? borrowed?.photo)!)}`;
  const [failed, setFailed] = createSignal(false);
  return (
    <div class="photo">
      <img
        src={`${photo}-480.webp`}
        srcset={`${photo}-480.webp 480w, ${photo}-768.webp 768w`}
        sizes="(max-width: 760px) calc(100vw - 32px), 352px"
        width="480"
        height="270"
        alt=""
        loading="lazy"
        decoding="async"
        hidden={failed()}
        onError={() => setFailed(true)}
      />
      <span class="photo-fallback" hidden={!failed()}>
        Photo unavailable
      </span>
      <Show
        when={borrowed}
        fallback={
          <Show when={place.pa}>
            <span class="photo-credit">
              Photo:{" "}
              <Show when={place.pu} fallback={place.pa}>
                <a href={place.pu} target="_blank" rel="noopener">
                  {place.pa}
                </a>
              </Show>{" "}
              · Google
            </span>
          </Show>
        }
      >
        <span class="photo-label">Building {borrowed?.n}</span>
      </Show>
    </div>
  );
}

export type PlacePhotos = { list: readonly Photo[]; busy: number; error: string };

function PersonalPhotos(props: {
  photos: PlacePhotos;
  onAdd: (files: File[]) => void;
  onRemove: (photo: Photo) => void;
}) {
  let input!: HTMLInputElement;
  const date = (at: string) =>
    new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <section class="shots" id="dphotos" aria-label="Your photos">
      <div class="shot-row">
        <For each={props.photos.list}>
          {(photo) => (
            <div class="shot" style={{ "aspect-ratio": `${photo.w}/${photo.h}` }}>
              <a href={photoUrl(photo)} target="_blank" rel="noopener">
                <img
                  src={photoUrl(photo)}
                  width={photo.w}
                  height={photo.h}
                  alt={`Your photo from ${date(photo.at)}`}
                  loading="lazy"
                  decoding="async"
                />
              </a>
              <button
                class="shot-x"
                type="button"
                aria-label={`Delete photo from ${date(photo.at)}`}
                onClick={() => {
                  if (confirm("Delete this photo?")) props.onRemove(photo);
                }}
              >
                <Close />
              </button>
            </div>
          )}
        </For>
        <button
          class="shot-add"
          type="button"
          aria-busy={props.photos.busy ? "true" : undefined}
          onClick={() => input.click()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.4-2h6.2l1.4 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
            <circle cx="12" cy="12.8" r="3.4" />
          </svg>
          <span>
            {props.photos.busy
              ? `Uploading ${props.photos.busy}…`
              : props.photos.list.length
                ? "Add"
                : "Add photos"}
          </span>
        </button>
      </div>
      <Show when={props.photos.error}>
        <p class="shot-err" role="status">
          {props.photos.error}
        </p>
      </Show>
      <input
        ref={(element) => {
          input = element;
        }}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.currentTarget.files?.length) props.onAdd(Array.from(e.currentTarget.files));
          e.currentTarget.value = "";
        }}
      />
    </section>
  );
}

export function PlaceDetail(props: {
  place: Place;
  marks: Marks;
  now: Date;
  signedIn: boolean;
  photos: PlacePhotos;
  note: string;
  onNote: (note: string) => void;
  onFlushNote: () => void;
  onVisit: (id: string) => void;
  onFavourite: (id: string) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onAddPhotos: (files: File[]) => void;
  onRemovePhoto: (photo: Photo) => void;
}) {
  // Each place has its own view instance.
  const place = props.place;
  const where = whereLabel(place);
  const kind =
    place.kind === "building"
      ? `${kindLabel(place)} ${place.n}`
      : `${kindLabel(place)}${where ? ` in ${where.replace(/^Building/, "building")}` : ""}`;
  const building = place.kind === "spot" && place.n ? BUILDING_BY_NUMBER.get(place.n) : undefined;
  const borrowed = !place.photo && building?.photo ? building : undefined;
  const related =
    place.kind === "building"
      ? PLACES.filter((p) => p.kind === "spot" && p.n === place.n)
      : building
        ? [building]
        : [];
  const hours = DAYS.some((day) => place[day]);
  const vacation = DAYS.some((day) => place.vac?.[day]);
  const hoursNote = place.note ?? place.hn;
  const open = createMemo(() => openStatus(place, props.now));
  const today = createMemo(() => currentRow(place, props.now));
  const mark = () => props.marks[place.id];
  const visitLabel = () => {
    const at = mark()?.vAt;
    if (at)
      return `Visited ${new Date(at).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })}`;
    return mark()?.v ? "Visited" : "Mark visited";
  };

  return (
    <>
      <header class="d-head" data-sheet-handle data-sheet-peek>
        <div class="d-top">
          <h2 id="dtitle" tabindex={-1}>
            {place.name}
          </h2>
          <Show when={place.en && place.ko}>
            <p class="ko" lang="ko">
              {place.ko}
            </p>
          </Show>
          <p class="kind">{kind}</p>
          <Show when={open()}>
            {(status) => (
              <p class="d-open" data-tone={status().tone}>
                {status().text}
              </p>
            )}
          </Show>
        </div>
        <button class="x" id="dclose" type="button" aria-label="Close" onClick={props.onClose}>
          <Close />
        </button>
      </header>
      <div class="scroll" data-sheet-scroll>
        <div class="d-body">
          <div class="acts">
            <button
              class="btn visit"
              id="dvisit"
              type="button"
              aria-pressed={mark()?.v ? "true" : "false"}
              onClick={() => props.onVisit(place.id)}
            >
              <Check />
              <span>{visitLabel()}</span>
            </button>
            <button
              class="btn fav"
              id="dfav"
              type="button"
              aria-label="Favourite"
              aria-pressed={mark()?.s ? "true" : "false"}
              title={mark()?.s ? "Remove from favourites" : "Add to favourites"}
              onClick={() => props.onFavourite(place.id)}
            >
              <Star />
              <span>Favourite</span>
            </button>
          </div>
          <Show
            when={
              props.signedIn &&
              (mark()?.v || props.photos.list.length || props.photos.busy || props.photos.error)
            }
          >
            <PersonalPhotos
              photos={props.photos}
              onAdd={props.onAddPhotos}
              onRemove={props.onRemovePhoto}
            />
          </Show>
          <Show when={place.photo || borrowed}>
            <ListedPhoto place={place} borrowed={borrowed} />
          </Show>
          <Show when={place.st}>
            <p class="warn">{STATUS_LABEL[place.st!] ?? place.st}. Check before you go.</p>
          </Show>
          <Show when={place.t === "storage_building" || place.t === "utility_building"}>
            <p class="warn">Storage or utility building. Students may not be allowed inside.</p>
          </Show>
          <Show when={hours || vacation || hoursNote || place.seats}>
            <section class="d-sec">
              <h3>Listed hours</h3>
              <div class="hours-card">
                <Show when={open()}>
                  {(status) => (
                    <p class="h-status" data-tone={status().tone}>
                      {status().text}
                    </p>
                  )}
                </Show>
                <Show when={hours}>
                  <HoursRows hours={place} today={today().vacation ? undefined : today().key} />
                </Show>
                <Show when={vacation}>
                  <p class="h-sub">During vacations</p>
                  <HoursRows
                    hours={place.vac!}
                    today={today().vacation ? today().key : undefined}
                  />
                </Show>
                <Show when={hoursNote}>
                  <p class="h-note">{hoursNote}</p>
                </Show>
                <Show when={place.seats}>
                  <dl class="hours h-seats">
                    <div class="h-row">
                      <dt>Seats</dt>
                      <dd>{place.seats}</dd>
                    </div>
                  </dl>
                </Show>
              </div>
            </section>
          </Show>
          <Show when={related.length}>
            <section class="d-sec">
              <h3>{place.kind === "building" ? `Inside building ${place.n}` : "Building"}</h3>
              <div class="inside">
                <For each={related}>
                  {(item) => (
                    <button
                      type="button"
                      style={{ "--gc": GROUP_BY_KEY[item.group].color }}
                      onClick={() => props.onOpen(item.id)}
                    >
                      <Badge place={item} visited={Boolean(props.marks[item.id]?.v)} />
                      <span>{item.name}</span>
                    </button>
                  )}
                </For>
              </div>
            </section>
          </Show>
          <section class="d-sec">
            <h3>
              <label for="dnote">Your notes</label>
            </h3>
            <textarea
              class="note"
              id="dnote"
              rows="3"
              maxlength={4000}
              placeholder="Quiet tables on 3F, good outlets, best iced latte…"
              value={props.note}
              onInput={(e) => props.onNote(e.currentTarget.value)}
              onBlur={props.onFlushNote}
            />
          </section>
          <PlaceLinks place={place} />
        </div>
      </div>
    </>
  );
}
