-- The chat list filtered by phone («Телефон 1» / «Телефон 2») is polled every 10 seconds: without this index it would read every chat.
CREATE INDEX idx_contacts_number ON contacts(number_id, last_message_at);
