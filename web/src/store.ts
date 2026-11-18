export type Mark = { v?: true; vAt?: string; s?: true; note?: string };
export type MarkPatch = { v?: boolean; vAt?: string; s?: boolean; note?: string };
export type SyncState = "local" | "connecting" | "synced" | "saving" | "offline" | "bad-key";

const KEY_STORAGE = "gp-key";
const MARKS_STORAGE = "gp-marks";
const PENDING_STORAGE = "gp-pending";
const SYNCED_STORAGE = "gp-synced";

function read<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be full or blocked. The in-memory state still works.
  }
}

function clean(mark: Mark): Mark {
  const out: Mark = {};
  if (mark.v) {
    out.v = true;
    out.vAt = mark.vAt ?? new Date().toISOString();
  }
  if (mark.s) out.s = true;
  if (mark.note?.trim()) out.note = mark.note;
  return out;
}

const isEmpty = (mark: Mark) => !mark.v && !mark.s && !mark.note;

export class MarkStore {
  marks: Record<string, Mark> = read(MARKS_STORAGE, {});
  state: SyncState = "local";
  private key: string | null = read<string | null>(KEY_STORAGE, null);
  private pending = new Set<string>(read<string[]>(PENDING_STORAGE, []));
  private listeners = new Set<() => void>();
  private chains = new Map<string, Promise<void>>();

  constructor() {
    const hashKey = new URLSearchParams(location.hash.slice(1)).get("key");
    if (hashKey) {
      this.key = hashKey;
      write(KEY_STORAGE, hashKey);
      history.replaceState(null, "", location.pathname + location.search);
    }
    addEventListener("online", () => void this.sync());
  }

  get hasKey(): boolean {
    return this.key !== null;
  }

  get(id: string): Mark {
    return this.marks[id] ?? {};
  }

  subscribe(fn: () => void): void {
    this.listeners.add(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private setState(state: SyncState): void {
    this.state = state;
    this.emit();
  }

  setKey(key: string): Promise<void> {
    this.key = key.trim() || null;
    write(KEY_STORAGE, this.key);
    return this.sync();
  }

  update(id: string, patch: MarkPatch): void {
    const next = clean({ ...this.get(id), ...patch } as Mark);
    if (!patch.v && "v" in patch) delete next.vAt;
    if (isEmpty(next)) delete this.marks[id];
    else this.marks[id] = next;
    write(MARKS_STORAGE, this.marks);
    this.emit();
    if (this.key) {
      this.pending.add(id);
      write(PENDING_STORAGE, [...this.pending]);
      void this.push(id);
    }
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(path, {
      ...init,
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
    });
    if (response.status === 401) {
      this.key = null;
      write(KEY_STORAGE, null);
      this.setState("bad-key");
      throw new Error("bad key");
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }

  private push(id: string): Promise<void> {
    const run = async () => {
      if (!this.key || !this.pending.has(id)) return;
      this.setState("saving");
      try {
        await this.request(`/api/marks/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(this.get(id)),
        });
        this.pending.delete(id);
        write(PENDING_STORAGE, [...this.pending]);
        if (this.state === "saving") this.setState(this.pending.size ? "saving" : "synced");
      } catch {
        if (this.state !== "bad-key") this.setState("offline");
      }
    };
    const chain = (this.chains.get(id) ?? Promise.resolve()).then(run);
    this.chains.set(id, chain);
    return chain;
  }

  /** Load marks from the server. Local marks that the server lacks are uploaded. */
  async sync(): Promise<void> {
    if (!this.key) {
      this.setState("local");
      return;
    }
    this.setState("connecting");
    try {
      const response = await this.request("/api/marks");
      const { marks } = (await response.json()) as { marks: Record<string, Mark> };
      // On the first sync, keep marks made before the key was added.
      // Later, the server wins except for edits not yet saved.
      if (!read(SYNCED_STORAGE, false)) {
        for (const id of Object.keys(this.marks)) {
          if (!(id in marks)) this.pending.add(id);
        }
        write(SYNCED_STORAGE, true);
      }
      const merged = { ...marks };
      for (const id of this.pending) {
        if (this.marks[id]) merged[id] = this.marks[id];
        else delete merged[id];
      }
      this.marks = merged;
      write(MARKS_STORAGE, this.marks);
      this.setState(this.pending.size ? "saving" : "synced");
      await Promise.all([...this.pending].map((id) => this.push(id)));
    } catch {
      if (this.state !== "bad-key") this.setState("offline");
    }
  }
}
