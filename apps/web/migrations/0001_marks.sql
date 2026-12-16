CREATE TABLE marks (
  id TEXT PRIMARY KEY,
  visited_at TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TEXT NOT NULL
);
