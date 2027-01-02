-- The AI manager: voice messages as text, ready photos and voice notes, reminders to silent clients. Only new columns and a new table.
ALTER TABLE messages ADD COLUMN transcript TEXT NOT NULL DEFAULT '';          -- a client's voice message as text
ALTER TABLE messages ADD COLUMN transcript_lang TEXT NOT NULL DEFAULT '';     -- language of the recording, 'none' = tried, nothing understood
-- follow_at: when to look at a silent chat ('' = never). follow_n: reminders made since the client's last message. remind_on: the day the client named.
ALTER TABLE contacts ADD COLUMN follow_at TEXT NOT NULL DEFAULT '';
ALTER TABLE contacts ADD COLUMN follow_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN remind_on TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_contacts_follow ON contacts(follow_at) WHERE follow_at != '';
-- The first message to a client who came from an advertisement: written once per product, sent without asking the model.
ALTER TABLE products ADD COLUMN agent_first TEXT NOT NULL DEFAULT '';
-- kind of a draft: 'reply' | 'follow'. files_json: ids of agent_files that go out together with the text.
ALTER TABLE agent_drafts ADD COLUMN kind TEXT NOT NULL DEFAULT 'reply';
ALTER TABLE agent_drafts ADD COLUMN files_json TEXT NOT NULL DEFAULT '[]';
-- Photos of a product (kind photo, product_id set) and recordings of the owner (kind voice; topic: trust | post | courier; lang: ru | kk).
CREATE TABLE agent_files (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('photo', 'voice')),
  product_id  TEXT NOT NULL DEFAULT '',
  topic       TEXT NOT NULL DEFAULT '',
  lang        TEXT NOT NULL DEFAULT '',
  label       TEXT NOT NULL DEFAULT '',
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  seconds     INTEGER NOT NULL DEFAULT 0,
  waveform    TEXT NOT NULL DEFAULT '',
  media_ref   TEXT NOT NULL,                     -- the file itself, in the media table (never cleaned up while it is listed here)
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_agent_files_product ON agent_files(product_id);
