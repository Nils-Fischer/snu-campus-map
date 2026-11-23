import { createCollection } from "@tanstack/db";
import type { PendingMutation } from "@tanstack/db";
import { startOfflineExecutor, WebOnlineDetector } from "@tanstack/offline-transactions";
import { QueryClient } from "@tanstack/query-core";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import { placeId } from "./data";

export type Mark = { v?: true; vAt?: string; s?: true; note?: string };
type MarkPatch = { v?: boolean; vAt?: string; s?: boolean; note?: string };
type Mutation = Pick<PendingMutation, "key" | "type" | "modified">;
type MarkRow = Mark & { id: string };
type MarkEdit = [id: string, mark: Mark];
export type SyncState = "local" | "connecting" | "synced" | "saving" | "offline";
/** `image` is the Google profile photo URL, if the account has one. */
export type Account = { id: string; email: string; name: string; image?: string | null };

/** The signed-in account, kept so the page can show it before the session check returns. */
const ACCOUNT_STORAGE = "gp-account";
/** The account whose marks this device holds. Null: the marks are this device's own. */
const OWNER_STORAGE = "gp-owner";
const MARKS_STORAGE = "gp-db-marks";
const QUERY_KEY = ["marks"] as const;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The collection can still hold the marks in memory.
  }
}

function patched(before: Mark, patch: MarkPatch): Mark {
  const next = { ...before, ...patch };
  const note = next.note?.slice(0, 4000);
  return {
    ...(next.v ? { v: true, vAt: next.vAt ?? new Date().toISOString() } : {}),
    ...(next.s ? { s: true } : {}),
    ...(note?.trim() ? { note } : {}),
  };
}

const hasMark = (mark: Mark) => Boolean(mark.v || mark.s || mark.note);
const sameMark = (a: Mark, b: Mark) =>
  a.v === b.v && a.vAt === b.vAt && a.s === b.s && a.note === b.note;

const markRow = (id: string, { v, vAt, s, note }: Mark): MarkRow => ({ id, v, vAt, s, note });

/** The current ID of a place: marks saved before two places merged use the old ID. */
const currentId = (id: string) => placeId(id) ?? id;

/** Move marks from merged place IDs to the kept ID. A mark on the kept ID wins. */
function currentMarks(marks: Record<string, Mark>) {
  const result: Record<string, Mark> = {};
  for (const [id, mark] of Object.entries(marks)) if (currentId(id) === id) result[id] = mark;
  for (const [id, mark] of Object.entries(marks)) result[currentId(id)] ??= mark;
  return result;
}

export class MarkStore {
  account = read<Account | null>(ACCOUNT_STORAGE, null);
  private owner = read<string | null>(OWNER_STORAGE, null);
  private sessionChecked = false;
  private verified = false;
  private events = new AbortController();
  private stateListeners = new Set<() => void>();
  private pulling?: Promise<void>;
  private writing?: Promise<void>;
  private queryClient = new QueryClient();
  private received: Record<string, Mark> = {};
  private cached = currentMarks(read<Record<string, Mark>>(MARKS_STORAGE, {}));
  state: SyncState = "local";

  readonly marks = createCollection(
    queryCollectionOptions({
      id: "passport-marks",
      queryClient: this.queryClient,
      queryKey: QUERY_KEY,
      getKey: (row: MarkRow) => row.id,
      initialData: Object.entries(this.cached).map(([id, mark]) => markRow(id, mark)),
      enabled: false,
      networkMode: "always",
      retry: (failures) => this.signedIn && failures < 2,
      retryDelay: (attempt) => 400 * (attempt + 1),
      queryFn: async ({ signal }): Promise<MarkRow[]> => {
        const response = await this.request("/api/marks", { signal });
        const body = (await response.json()) as { marks: Record<string, Mark> };
        signal.throwIfAborted();
        this.received = body.marks;
        return Object.entries(body.marks).map(([id, mark]) => markRow(id, mark));
      },
      onInsert: ({ transaction }) => this.save(transaction.mutations),
      onUpdate: ({ transaction }) => this.save(transaction.mutations),
      onDelete: ({ transaction }) => this.save(transaction.mutations),
    }),
  );

  private executor = this.startExecutor();
  private ready = Promise.all([this.marks.preload(), this.executor.waitForInit()]);

  constructor() {
    const { signal } = this.events;
    // Storage from the shared sync key, before accounts.
    try {
      localStorage.removeItem("gp-key");
      localStorage.removeItem("gp-db-synced");
    } catch {
      // The marks are still available from the collection.
    }
    // Another tab signed in, out or as someone else: reload, so this tab does not
    // send the old account's edits with the new account's cookie.
    addEventListener(
      "storage",
      (e) => {
        if (e.key !== ACCOUNT_STORAGE) return;
        const next = e.newValue ? (JSON.parse(e.newValue) as Account | null) : null;
        if ((next?.id ?? null) !== (this.account?.id ?? null)) location.reload();
      },
      { signal },
    );
    addEventListener("online", () => void this.sync(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden && this.state === "offline" && this.signedIn) void this.sync();
      },
      { signal },
    );
    addEventListener(
      "offline",
      () => {
        this.verified = false;
        if (this.signedIn) this.setState("offline");
      },
      { signal },
    );
  }

  dispose() {
    this.events.abort();
    this.executor.dispose();
    this.queryClient.clear();
  }

  get signedIn() {
    return this.account !== null;
  }

  get(id: string): Mark {
    return this.marks.get(id) ?? {};
  }

  onStatus(fn: () => void) {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  private setState(state: SyncState) {
    if (this.state === state) return;
    this.state = state;
    this.emit();
  }

  private emit() {
    for (const listener of this.stateListeners) listener();
  }

  private setAccount(account: Account | null) {
    const same = (["id", "email", "name", "image"] as const).every(
      (key) => (this.account?.[key] ?? null) === (account?.[key] ?? null),
    );
    if (same) return;
    this.account = account;
    write(ACCOUNT_STORAGE, account);
    if (!account) {
      this.verified = false;
      this.state = "local";
    }
    this.emit();
  }

  /** Send the browser to Google. It comes back to this page, signed in. */
  async signIn() {
    const response = await fetch("/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        callbackURL: location.pathname + location.search,
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { url } = (await response.json()) as { url?: string };
    if (!url) throw new Error("No sign-in URL");
    location.assign(url);
  }

  /** The changes that did not reach the server yet. */
  get unsaved() {
    return this.executor.getPendingCount();
  }

  /** Sign out and remove the account's marks from this device. */
  async signOut() {
    await Promise.race([
      this.writing?.catch(() => {}),
      new Promise((resolve) => {
        setTimeout(resolve, 3000);
      }),
    ]);
    const response = await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await this.forgetLocal();
    write(ACCOUNT_STORAGE, null);
  }

  /** Remove the marks and queued changes that belong to an account. */
  private async forgetLocal() {
    await this.executor.clearOutbox();
    this.persistSnapshot({});
    this.owner = null;
    write(OWNER_STORAGE, null);
  }

  /** Ask the Worker who is signed in. A change of account replaces the marks here. */
  private async loadSession() {
    const response = await fetch("/api/auth/get-session", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as { user?: Account } | null;
    const user = body?.user;
    this.sessionChecked = true;
    if (user && this.owner && this.owner !== user.id) {
      // These marks are another account's. Do not merge them into this one.
      await this.forgetLocal();
      this.owner = user.id;
      write(OWNER_STORAGE, user.id);
    }
    this.setAccount(
      user ? { id: user.id, email: user.email, name: user.name, image: user.image ?? null } : null,
    );
  }

  private startExecutor() {
    const detector = new WebOnlineDetector();
    detector.isOnline = () => this.signedIn && this.verified && navigator.onLine;
    return startOfflineExecutor({
      collections: { marks: this.marks },
      onlineDetector: detector,
      maxConcurrency: 1,
      mutationFns: { saveMarks: ({ transaction }) => this.save(transaction.mutations) },
    });
  }

  private async request(path: string, init?: RequestInit) {
    const user = this.account?.id;
    if (!user) throw new Error("Not signed in");
    const response = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json" },
    });
    if (this.account?.id !== user) throw new Error("The account changed");
    if (response.status === 401) {
      this.setAccount(null);
      throw new Error("The session ended");
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }

  private persistSnapshot(records: Record<string, Mark>) {
    this.cached = records;
    write(MARKS_STORAGE, records);
  }

  private confirm(id: string, mark: Mark) {
    if (hasMark(mark)) this.cached[id] = mark;
    else delete this.cached[id];
    this.persistSnapshot(this.cached);
  }

  private save(mutations: readonly Mutation[]) {
    const writing = this.writeMarks(mutations).finally(() => {
      if (this.writing === writing) this.writing = undefined;
    });
    this.writing = writing;
    return writing;
  }

  private async writeMarks(mutations: readonly Mutation[]) {
    this.setState("saving");
    try {
      for (const mutation of mutations) {
        // A write queued offline before a merge still has the old ID.
        const id = currentId(String(mutation.key));
        const { id: _key, ...mark } = mutation.modified as MarkRow;
        const response = await this.request(`/api/marks/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(mutation.type === "delete" ? {} : mark),
        });
        const result = (await response.json()) as { mark: Mark };
        await this.applyConfirmed(id, result.mark);
      }
      if (this.executor.getPendingCount() <= 1) this.setState("synced");
    } catch (error) {
      if (this.signedIn) this.setState("offline");
      throw error;
    }
  }

  private async applyConfirmed(id: string, mark: Mark) {
    if (hasMark(mark)) await this.marks.utils.writeUpsert(markRow(id, mark));
    else if (this.cached[id]) await this.marks.utils.writeDelete(id);
    this.confirm(id, mark);
  }

  private enqueue(edits: MarkEdit[]) {
    const transaction = this.executor.createOfflineTransaction({
      mutationFnName: "saveMarks",
      autoCommit: false,
    });
    transaction.mutate(() => {
      for (const [id, mark] of edits) {
        const before = this.get(id);
        if (sameMark(before, mark)) continue;
        if (!hasMark(mark)) this.marks.delete(id);
        else if (!this.marks.has(id)) this.marks.insert({ id, ...mark });
        else
          this.marks.update(id, (draft) => {
            delete draft.v;
            delete draft.vAt;
            delete draft.s;
            delete draft.note;
            Object.assign(draft, mark);
          });
      }
    });
    return transaction.commit();
  }

  update(id: string, patch: MarkPatch) {
    void this.ready
      .then(async () => {
        const mark = patched(this.get(id), patch);
        if (!this.signedIn && !this.owner && !this.executor.getPendingCount()) {
          await this.applyConfirmed(id, mark);
        } else {
          if (!navigator.onLine) this.setState("offline");
          await this.enqueue([[id, mark]]);
        }
      })
      .catch(() => {
        if (this.signedIn) this.setState("offline");
      });
  }

  sync() {
    if (this.pulling) return this.pulling;
    this.pulling = this.pullMarks().finally(() => {
      this.pulling = undefined;
    });
    return this.pulling;
  }

  private async pullMarks() {
    try {
      await this.ready;
      if (!navigator.onLine) {
        if (this.signedIn) this.setState("offline");
        return;
      }
      if (!this.sessionChecked) await this.loadSession();
      const user = this.account?.id;
      if (!user) return;
      this.verified = false;
      this.setState("connecting");
      await this.writing?.catch(() => {});
      if (this.account?.id !== user) return;
      const local = { ...this.cached };
      await this.marks.utils.refetch({ throwOnError: true });
      if (this.account?.id !== user) return;

      // The first sync of this device merges its own marks into the account.
      const edits = this.owner === user ? [] : await this.firstSyncEdits(local);
      if (this.account?.id !== user) return;
      // Keep the device's marks in the saved snapshot until the first upload settles.
      this.persistSnapshot({ ...this.received, ...Object.fromEntries(edits) });
      this.verified = true;
      if (edits.length)
        void this.enqueue(edits)
          .then(() => this.recordOwner(user))
          .catch(() => {});
      else this.recordOwner(user);
      this.setState(edits.length || this.executor.getPendingCount() ? "saving" : "synced");
      this.executor.getOnlineDetector().notifyOnline();
    } catch {
      if (this.signedIn) this.setState("offline");
    }
  }

  private async firstSyncEdits(local: Record<string, Mark>): Promise<MarkEdit[]> {
    const pending = new Set(
      (await this.executor.peekOutbox()).flatMap(({ mutations }) =>
        mutations.map(({ key }) => String(key)),
      ),
    );
    const edits: MarkEdit[] = [];
    for (const [id, mine] of Object.entries(local)) {
      if (pending.has(id) || this.marks.get(id)?.$hasPendingWrites) continue;
      const theirs = this.received[id];
      if (!theirs) {
        edits.push([id, mine]);
        continue;
      }
      // Merge each field, so a server mark does not drop the device's visit or note.
      const notes = [theirs.note, mine.note].filter((n): n is string => Boolean(n?.trim()));
      const merged = patched(theirs, {
        v: Boolean(theirs.v || mine.v),
        vAt: [theirs.vAt, mine.vAt]
          .filter((at): at is string => Boolean(at))
          .sort((a, b) => a.localeCompare(b))[0],
        s: Boolean(theirs.s || mine.s),
        note: [...new Set(notes)].join("\n\n"),
      });
      if (!sameMark(merged, theirs)) edits.push([id, merged]);
    }
    return edits;
  }

  private recordOwner(user: string) {
    if (this.owner === user) return;
    this.owner = user;
    write(OWNER_STORAGE, user);
  }
}
