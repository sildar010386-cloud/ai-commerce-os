-- «Жильцы»: flats, residents by the place (not by the flat), monthly rent, payments, deposits and the journal of every change.
-- No personal documents here (no ИИН, no passport numbers): name, phone and money only.
ALTER TABLE users ADD COLUMN homes_only INTEGER NOT NULL DEFAULT 0;   -- 1 = this login sees nothing but «Жильцы»
CREATE TABLE homes_flats (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, beds INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  example INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE homes_people (
  id INTEGER PRIMARY KEY AUTOINCREMENT, flat_id INTEGER NOT NULL REFERENCES homes_flats(id), name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '', parent TEXT NOT NULL DEFAULT '', parent_phone TEXT NOT NULL DEFAULT '',
  deposit INTEGER NOT NULL DEFAULT 0, deposit_back INTEGER NOT NULL DEFAULT 0,     -- received / given back when the resident left
  contract INTEGER NOT NULL DEFAULT 0, until TEXT NOT NULL DEFAULT '',             -- contract signed; its last day
  moved_in TEXT NOT NULL, left_on TEXT NOT NULL DEFAULT '', left_note TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX idx_homes_people_flat ON homes_people(flat_id);
CREATE UNIQUE INDEX idx_homes_people_stamp ON homes_people(created_at);
-- The rent valid from a month on; a new price never changes the months before it.
CREATE TABLE homes_rents (person_id INTEGER NOT NULL REFERENCES homes_people(id), month TEXT NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (person_id, month)) WITHOUT ROWID;
-- A payment is never erased: a wrong one is cancelled and stays visible with who cancelled it and why.
CREATE TABLE homes_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES homes_people(id), month TEXT NOT NULL, amount INTEGER NOT NULL,
  method TEXT NOT NULL, paid_on TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL,
  void_at TEXT NOT NULL DEFAULT '', void_by TEXT NOT NULL DEFAULT '', void_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_homes_payments_person ON homes_payments(person_id);
CREATE TABLE homes_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, person_id INTEGER, detail TEXT NOT NULL);
CREATE INDEX idx_homes_log_person ON homes_log(person_id);
INSERT INTO revs (name, n) VALUES ('homes', 1);
