-- The free D1 plan allows 5 million rows read a day (reached on 2026-12-26: nobody could sign in). These polled queries read every chat.
CREATE INDEX idx_contacts_unread ON contacts(unread) WHERE unread > 0;
CREATE INDEX idx_contacts_inbound ON contacts(last_inbound_at) WHERE last_inbound_at != '';
CREATE INDEX idx_contacts_target ON contacts(first_message_at) WHERE traffic = 'target';
