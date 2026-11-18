import { For, Show, createMemo, createSignal } from "solid-js";
import { GROUPS, PLACES } from "./data";
import type { GroupKey } from "./data";
import type { Account, SyncState } from "./store";

type Progress = { total: number; visited: number; stars: number };
export type GroupProgress = Record<GroupKey, Progress>;

const ARC = 100;
const GAP = 9;
const RING_LENGTH = GROUPS.length * ARC;

function Ring(props: { radius: number; progress: GroupProgress; percent?: number }) {
  return (
    <svg class="ring" viewBox="0 0 48 48" aria-hidden="true">
      <For each={GROUPS}>
        {(group, index) => {
          const stats = () => props.progress[group.key];
          const offset = () => -(index() * ARC + GAP / 2);
          const length = () =>
            stats().total ? ((ARC - GAP) * stats().visited) / stats().total : 0;
          return (
            <>
              <circle
                class="r-track"
                cx="24"
                cy="24"
                r={props.radius}
                pathLength={RING_LENGTH}
                style={{ "--gc": group.color }}
                stroke-dashoffset={offset()}
                stroke-dasharray={`${ARC - GAP} ${RING_LENGTH}`}
              />
              <circle
                class="r-fill"
                cx="24"
                cy="24"
                r={props.radius}
                pathLength={RING_LENGTH}
                style={{ "--gc": group.color }}
                stroke-dashoffset={offset()}
                stroke-dasharray={`${length().toFixed(2)} ${RING_LENGTH}`}
              />
            </>
          );
        }}
      </For>
      <Show when={props.percent !== undefined}>
        <text x="24" y="24" class="r-pct">
          {props.percent}%
        </text>
      </Show>
    </svg>
  );
}

function Avatar(props: { account: Account | null }) {
  const [failed, setFailed] = createSignal<string>();
  const photo = () => (props.account?.image !== failed() ? props.account?.image : undefined);
  const initial = () => {
    const name = (props.account?.name || props.account?.email || "").trim();
    const [first] = new Intl.Segmenter().segment(name);
    return first?.segment.toUpperCase() ?? "?";
  };
  return (
    <span
      class="avatar"
      aria-hidden="true"
      data-kind={photo() ? "photo" : props.account ? "initial" : "person"}
    >
      <Show
        when={props.account}
        fallback={
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8.2" r="4.2" />
            <path d="M3.8 20.2c.9-4 4.1-6.4 8.2-6.4s7.3 2.4 8.2 6.4c.1.5-.3.8-.8.8H4.6c-.5 0-.9-.3-.8-.8z" />
          </svg>
        }
      >
        <Show when={photo()} keyed>
          {(url) => (
            <img
              src={url}
              alt=""
              referrerpolicy="no-referrer"
              decoding="async"
              onError={() => setFailed(url)}
            />
          )}
        </Show>
        <span class="initial">{initial()}</span>
      </Show>
    </span>
  );
}

export function Profile(props: {
  account: Account | null;
  state: SyncState;
  progress: GroupProgress;
  open: boolean;
  busy: boolean;
  error: string;
  onToggle: (event: ToggleEvent) => void;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const summary = createMemo(() => {
    const progress = Object.values(props.progress);
    const visited = progress.reduce((total, row) => total + row.visited, 0);
    const stars = progress.reduce((total, row) => total + row.stars, 0);
    return {
      text: `${visited} of ${PLACES.length} visited`,
      stars,
      percent: Math.round((visited / PLACES.length) * 100),
    };
  });
  const offline = () => Boolean(props.account) && props.state === "offline";
  const label = () => {
    const { text, stars } = summary();
    const who = props.account
      ? `Account ${props.account.name || props.account.email}`
      : "Not signed in";
    const favourites = stars ? `, ${stars} ${stars === 1 ? "favourite" : "favourites"}` : "";
    return `Passport, ${text}${favourites}. ${who}${offline() ? ". Offline, changes sync later" : ""}`;
  };
  return (
    <>
      <button
        class="profile"
        id="profile"
        type="button"
        popovertarget="account"
        aria-controls="account"
        aria-expanded={props.open ? "true" : "false"}
        aria-label={label()}
        title={label()}
      >
        <Ring radius={22} progress={props.progress} />
        <Avatar account={props.account} />
        <span class="sync-dot" hidden={!offline()} />
      </button>
      <div
        class="account"
        id="account"
        popover="auto"
        role="dialog"
        aria-labelledby="account-title"
        onToggle={props.onToggle}
      >
        <Show when={props.account}>
          <div class="acc-user">
            <Avatar account={props.account} />
            <div class="acc-id">
              <p class="acc-name">{props.account?.name || props.account?.email}</p>
              <p class="acc-email">{props.account?.name ? props.account.email : ""}</p>
            </div>
          </div>
        </Show>
        <div class="summary">
          <Ring radius={20} progress={props.progress} percent={summary().percent} />
          <div class="sum-text">
            <h2 id="account-title">Gwanak Passport</h2>
            <p>
              {summary().text}
              <Show when={summary().stars}>
                , {summary().stars}{" "}
                <span class="tstar" aria-label="favourites">
                  ★
                </span>
              </Show>
            </p>
          </div>
        </div>
        <ul class="acc-groups">
          <For each={GROUPS}>
            {(group) => (
              <li style={{ "--gc": group.color }}>
                <span class="ag-dot" />
                <span class="ag-l">{group.label}</span>
                <span class="ag-n">
                  {props.progress[group.key].visited}/{props.progress[group.key].total}
                </span>
              </li>
            )}
          </For>
        </ul>
        <p class="acc-sync" role="status" hidden={!offline()}>
          Offline. Changes sync later.
        </p>
        <Show
          when={props.account}
          fallback={
            <div class="acc-signin">
              <p>Visits are saved on this device until you sign in.</p>
              <button
                class="gsi"
                id="signin"
                type="button"
                disabled={props.busy}
                onClick={props.onSignIn}
              >
                <GoogleLogo />
                <span>Sign in with Google</span>
              </button>
            </div>
          }
        >
          <button
            class="btn acc-out"
            id="signout"
            type="button"
            disabled={props.busy}
            onClick={props.onSignOut}
          >
            Sign out
          </button>
        </Show>
        <p class="acc-err" role="alert" hidden={!props.error}>
          {props.error}
        </p>
      </div>
    </>
  );
}

function GoogleLogo() {
  return (
    <svg class="gsi-logo" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
