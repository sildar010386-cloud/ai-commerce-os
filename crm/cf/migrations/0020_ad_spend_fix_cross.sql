-- The owner, 2027-01-02, asked to delete these rows: the campaign ran on 5-6 November only, everything after was charged by mistake.
-- 57 rows; a copy of all 59 is kept in the private repository.
DELETE FROM ad_spend WHERE campaign_id = 1 AND date > '2026-11-06';
-- What to offer once after an accepted order («Кстати, к этому товару берут…»): a text of the product card, '' = nothing.
ALTER TABLE products ADD COLUMN agent_cross TEXT NOT NULL DEFAULT '';
