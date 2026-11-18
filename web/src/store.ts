import { createCollection, type PendingMutation } from "@tanstack/db";
import { startOfflineExecutor, WebOnlineDetector } from "@tanstack/offline-transactions";
import { QueryClient } from "@tanstack/query-core";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

export type Mark = { v?: true; vAt?: string; s?: true; note?: string };
export type MarkPatch = { v?: boolean; vAt?: string; s?: boolean; note?: string };
type Mutation = Pick<PendingMutation, "key" | "type" | "modified">;
export type MarkRow = Mark & { id: string };
type MarkEdit = [id: string, mark: Mark];
export type SyncState = "local" | "connecting" | "synced" | "saving" | "offline" | "bad-key";

const KEY_STORAGE = "gp-key";
const MARKS_STORAGE = "gp-db-marks";
const SYNCED_STORAGE = "gp-db-synced";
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

export class MarkStore {
  private key = read<string | null>(KEY_STORAGE, null);
  private syncedBefore = read(SYNCED_STORAGE, false);
  private verified = false;
  private stateListeners = new Set<() => void>();
  private pulling?: Promise<void>;
  private writing?: Promise<void>;
  private queryClient = new QueryClient();
  private received: Record<string, Mark> = {};
  private cached = read<Record<string, Mark>>(MARKS_STORAGE, {});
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
      retry: (failures) => this.hasKey && failures < 2,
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
    const hashKey = new URLSearchParams(location.hash.slice(1)).get("key");
    if (hashKey) {
      this.key = hashKey;
      write(KEY_STORAGE, hashKey);
      history.replaceState(null, "", location.pathname + location.search);
    }
    addEventListener("online", () => void this.sync());
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && this.state === "offline" && this.hasKey) void this.sync();
    });
    addEventListener("offline", () => {
      this.verified = false;
      if (this.key) this.setState("offline");
    });
  }

  get hasKey() {
    return this.key !== null;
  }

  get(id: string): Mark {
    return this.marks.get(id) ?? {};
  }

  onStatus(fn: () => void) {
    this.stateListeners.add(fn);
  }

  private setState(state: SyncState) {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.stateListeners) listener();
  }

  async setKey(key: string) {
    this.key = key.trim() || null;
    write(KEY_STORAGE, this.key);
    this.verified = false;
    await this.queryClient.cancelQueries({ queryKey: QUERY_KEY });
    await this.pulling;
    return this.sync();
  }

  private startExecutor() {
    const detector = new WebOnlineDetector();
    detector.isOnline = () => this.hasKey && this.verified && navigator.onLine;
    return startOfflineExecutor({
      collections: { marks: this.marks },
      onlineDetector: detector,
      maxConcurrency: 1,
      mutationFns: { saveMarks: ({ transaction }) => this.save(transaction.mutations) },
    });
  }

  private async request(path: string, init?: RequestInit) {
    const key = this.key;
    if (!key) throw new Error("A sync key is required");
    const response = await fetch(path, {
      ...init,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    });
    if (this.key !== key) throw new Error("The sync key changed");
    if (response.status === 401) {
      this.verified = false;
      this.key = null;
      write(KEY_STORAGE, null);
      this.setState("bad-key");
      throw new Error("The sync key was rejected");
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
        const id = String(mutation.key);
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
      if (this.state !== "bad-key") this.setState("offline");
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
        if (!this.key && !this.syncedBefore && !this.executor.getPendingCount()) {
          await this.applyConfirmed(id, mark);
        } else {
          if (!navigator.onLine) this.setState("offline");
          await this.enqueue([[id, mark]]);
        }
      })
      .catch(() => {
        if (this.state !== "bad-key") this.setState("offline");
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
      const key = this.key;
      if (!key) return;
      if (!navigator.onLine) {
        this.setState("offline");
        return;
      }
      this.verified = false;
      this.setState("connecting");
      await this.writing?.catch(() => {});
      if (this.key !== key) return;
      const local = { ...this.cached };
      await this.marks.utils.refetch({ throwOnError: true });
      if (this.key !== key) return;

      const edits = this.syncedBefore ? [] : await this.firstSyncEdits(local);
      if (this.key !== key) return;
      // Keep pre-key marks in the saved snapshot until the first upload settles.
      this.persistSnapshot({ ...this.received, ...Object.fromEntries(edits) });
      this.verified = true;
      if (edits.length)
        void this.enqueue(edits)
          .then(() => this.recordFirstSync())
          .catch(() => {});
      else this.recordFirstSync();
      this.setState(edits.length || this.executor.getPendingCount() ? "saving" : "synced");
      this.executor.getOnlineDetector().notifyOnline();
    } catch {
      if (this.state !== "bad-key") this.setState("offline");
    }
  }

  private async firstSyncEdits(local: Record<string, Mark>): Promise<MarkEdit[]> {
    const pending = new Set(
      (await this.executor.peekOutbox()).flatMap(({ mutations }) =>
        mutations.map(({ key }) => key),
      ),
    );
    return Object.entries(local).filter(
      ([id]) =>
        !(id in this.received) && !pending.has(id) && !this.marks.get(id)?.$hasPendingWrites,
    );
  }

  private recordFirstSync() {
    if (this.syncedBefore) return;
    this.syncedBefore = true;
    write(SYNCED_STORAGE, true);
  }
}
