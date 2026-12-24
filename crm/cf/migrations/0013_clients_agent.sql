-- «Клиентская база», sending in batches and the AI sales agent. Only new tables, columns and indexes: existing rows are untouched.

CREATE TABLE base_clients (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  phone          TEXT NOT NULL UNIQUE,               -- digits, international (8701.. is stored as 7701..)
  name           TEXT NOT NULL DEFAULT '',
  city           TEXT NOT NULL DEFAULT '',
  product        TEXT NOT NULL DEFAULT '',           -- what the client asked about / bought (free text)
  bought         INTEGER NOT NULL DEFAULT 0,
  last_order_at  TEXT NOT NULL DEFAULT '',           -- YYYY-MM-DD
  note           TEXT NOT NULL DEFAULT '',
  search_text    TEXT NOT NULL DEFAULT '',           -- lower-cased name, city, product (SQLite LIKE is not case-blind for Cyrillic)
  source         TEXT NOT NULL DEFAULT 'import' CHECK (source IN ('import', 'chats', 'orders', 'phonebook')),
  is_client      INTEGER NOT NULL DEFAULT 1,         -- 1 = may be written to; 0 = a phone-book contact not matched yet; -1 = «Не клиент»
  number_id      INTEGER,                            -- which business number to write from (NULL = any)
  contact_id     INTEGER,
  status         TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'queued', 'sent', 'replied', 'ordered', 'failed')),
  opt_out        INTEGER NOT NULL DEFAULT 0,
  opt_out_at     TEXT NOT NULL DEFAULT '',
  last_sent_at   TEXT NOT NULL DEFAULT '',
  sends          INTEGER NOT NULL DEFAULT 0,
  last_reply_at  TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE campaigns (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  product_id  TEXT,
  texts       TEXT NOT NULL DEFAULT '[]',            -- JSON: 1..3 variants, used in turn
  filter      TEXT NOT NULL DEFAULT '{}',            -- JSON audience filter
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE base_sends (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id  INTEGER NOT NULL,
  client_id    INTEGER NOT NULL,
  number_id    INTEGER NOT NULL,
  text         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'cancelled')),
  outbox_id    INTEGER,
  message_id   INTEGER,
  created_at   TEXT NOT NULL,
  sent_at      TEXT NOT NULL DEFAULT '',
  done_at      TEXT NOT NULL DEFAULT '',             -- when it became sent / failed / cancelled
  replied_at   TEXT NOT NULL DEFAULT '',
  stopped_at   TEXT NOT NULL DEFAULT '',             -- the client answered STOP to this one
  UNIQUE (campaign_id, client_id)
);
CREATE INDEX idx_base_sends_client ON base_sends(client_id);
CREATE INDEX idx_base_sends_outbox ON base_sends(outbox_id);
CREATE INDEX idx_base_sends_day ON base_sends(number_id, created_at);

-- A batch item waits until not_before ('' = an ordinary chat message, goes out at once).
ALTER TABLE outbox ADD COLUMN not_before TEXT NOT NULL DEFAULT '';
-- by_base: the chat was created by a sending of ours (not a new inquiry). agent_due_at: when the AI agent should answer ('' = no job).
ALTER TABLE contacts ADD COLUMN by_base INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN agent_due_at TEXT NOT NULL DEFAULT '';
ALTER TABLE contacts ADD COLUMN agent_tries INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_contacts_agent_due ON contacts(agent_due_at) WHERE agent_due_at != '';
-- Who wrote an outgoing message: 0 = a person, 1 = the AI agent by itself, 2 = a sending from the base.
ALTER TABLE messages ADD COLUMN by_bot INTEGER NOT NULL DEFAULT 0;

-- What the agent may offer. agent_kind: '' | thing | cosmetic | supplement; all but 'thing' need agent_composition. agent_prices: JSON [{qty, price, label}] (price is for the whole option).
ALTER TABLE products ADD COLUMN agent_ok INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN agent_card TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN agent_prices TEXT NOT NULL DEFAULT '[]';
ALTER TABLE products ADD COLUMN agent_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN agent_composition TEXT NOT NULL DEFAULT '';

CREATE TABLE agent_drafts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id     INTEGER NOT NULL,
  in_message_id  INTEGER NOT NULL DEFAULT 0,
  text           TEXT NOT NULL DEFAULT '',
  action         TEXT NOT NULL DEFAULT 'none',
  reason         TEXT NOT NULL DEFAULT '',
  order_json     TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'edited', 'dismissed', 'auto', 'error', 'replaced')),
  model          TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  decided_at     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_agent_drafts_contact ON agent_drafts(contact_id, id);
CREATE INDEX idx_agent_drafts_day ON agent_drafts(created_at);
