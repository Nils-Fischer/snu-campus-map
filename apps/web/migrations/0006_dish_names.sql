-- English for each Korean text on the menus: dish names, buffet items, counters and notes.
-- The cron adds texts it has not seen. A text keeps its first translation.
CREATE TABLE dish_names (
  ko TEXT PRIMARY KEY,
  en TEXT NOT NULL,
  model TEXT NOT NULL,
  translated_at TEXT NOT NULL
);
