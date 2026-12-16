-- Marks belong to a user. Rows from before accounts keep user_id NULL until the owner
-- (OWNER_EMAIL) signs in; the Worker then claims them.
CREATE TABLE marks_new (
  user_id TEXT REFERENCES "user" ("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  visited_at TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, id)
);
INSERT INTO marks_new (user_id, id, visited_at, favorite, note, updated_at)
  SELECT NULL, id, visited_at, favorite, note, updated_at FROM marks;
DROP TABLE marks;
ALTER TABLE marks_new RENAME TO marks;

-- Photos that users take at a place. The image is in R2 under r2_key.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  place_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX photos_user_place_idx ON photos (user_id, place_id);
