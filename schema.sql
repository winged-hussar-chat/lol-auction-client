CREATE TABLE IF NOT EXISTS auction (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, data TEXT);
INSERT OR IGNORE INTO auction VALUES (1, 0, NULL);
CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rooms_entry_deadline ON rooms(json_extract(data,'$.entryDeadline')) WHERE json_extract(data,'$.entryDeadline') IS NOT NULL;
CREATE TABLE IF NOT EXISTS practice_roster (id INTEGER PRIMARY KEY CHECK(id=1), rows_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS practices (token TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL);
