-- Daily use of the free Cloudflare plan (day = UTC date, the limits reset at 00:00 UTC = 05:00 Almaty). See metered() in worker.js.
CREATE TABLE usage (day TEXT PRIMARY KEY, reads INTEGER NOT NULL DEFAULT 0, writes INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 0, alerted TEXT NOT NULL DEFAULT '') WITHOUT ROWID;
-- Change counters: an open page asks «anything new?» instead of reading every order again. Triggers, so no write can be missed.
CREATE TABLE revs (name TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;
INSERT INTO revs (name, n) VALUES ('orders', 1), ('products', 1);
CREATE TRIGGER rev_orders_i AFTER INSERT ON orders BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_orders_u AFTER UPDATE ON orders BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_orders_d AFTER DELETE ON orders BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_items_i AFTER INSERT ON order_items BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_items_u AFTER UPDATE ON order_items BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_items_d AFTER DELETE ON order_items BEGIN UPDATE revs SET n = n + 1 WHERE name = 'orders'; END;
CREATE TRIGGER rev_products_i AFTER INSERT ON products BEGIN UPDATE revs SET n = n + 1 WHERE name = 'products'; END;
CREATE TRIGGER rev_products_u AFTER UPDATE ON products BEGIN UPDATE revs SET n = n + 1 WHERE name = 'products'; END;
CREATE TRIGGER rev_products_d AFTER DELETE ON products BEGIN UPDATE revs SET n = n + 1 WHERE name = 'products'; END;
