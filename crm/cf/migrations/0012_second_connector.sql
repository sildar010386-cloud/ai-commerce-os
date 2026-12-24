-- Two WhatsApp phones: the connector table holds up to two rows (slot 1 = the existing installation, slot 2 = the second phone).
-- SQLite cannot change a CHECK constraint, so the table is rebuilt. Row 1 is copied column by column (key hash, phone, state,
-- pending command: everything), so the installed program keeps working with its key. Nothing references this table.
CREATE TABLE connector_new (
  id                INTEGER PRIMARY KEY CHECK (id IN (1, 2)),
  token_hash        TEXT NOT NULL DEFAULT '',
  token_created_at  TEXT NOT NULL DEFAULT '',
  state             TEXT NOT NULL DEFAULT '',
  qr_data           TEXT NOT NULL DEFAULT '',
  qr_at             TEXT NOT NULL DEFAULT '',
  phone             TEXT NOT NULL DEFAULT '',
  name              TEXT NOT NULL DEFAULT '',
  version           TEXT NOT NULL DEFAULT '',
  last_seen_at      TEXT NOT NULL DEFAULT '',
  pending_command   TEXT NOT NULL DEFAULT '',
  switch_on_open    INTEGER NOT NULL DEFAULT 0,
  instance          TEXT NOT NULL DEFAULT '',
  command_id        TEXT NOT NULL DEFAULT '',
  last_error        TEXT NOT NULL DEFAULT '',
  last_error_at     TEXT NOT NULL DEFAULT ''
);
INSERT INTO connector_new (id, token_hash, token_created_at, state, qr_data, qr_at, phone, name, version, last_seen_at, pending_command, switch_on_open, instance, command_id, last_error, last_error_at)
  SELECT id, token_hash, token_created_at, state, qr_data, qr_at, phone, name, version, last_seen_at, pending_command, switch_on_open, instance, command_id, last_error, last_error_at FROM connector;
DROP TABLE connector;
ALTER TABLE connector_new RENAME TO connector;
INSERT OR IGNORE INTO connector (id) VALUES (1);
INSERT OR IGNORE INTO connector (id) VALUES (2);
