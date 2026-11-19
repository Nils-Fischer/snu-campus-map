CREATE TABLE menus (
  place_id TEXT NOT NULL,
  date TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('breakfast', 'lunch', 'dinner')),
  -- The page URL the meal came from. A later copy of that page replaces its meals.
  source TEXT NOT NULL,
  data_json TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  source_note TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (date, place_id, meal)
);

CREATE TABLE menu_changes (
  place_id TEXT NOT NULL,
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  changed_at TEXT NOT NULL
);

-- The first observation sets the baseline. Later changes to the served menu go in the log.
CREATE TRIGGER log_menu_change AFTER UPDATE ON menus
WHEN OLD.data_json <> NEW.data_json OR OLD.source_note <> NEW.source_note
BEGIN
  INSERT INTO menu_changes (place_id, date, meal, changed_at)
  VALUES (NEW.place_id, NEW.date, NEW.meal, NEW.changed_at);
END;
