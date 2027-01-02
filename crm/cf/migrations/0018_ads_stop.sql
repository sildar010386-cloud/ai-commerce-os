-- The owner, 2027-01-02: the advertising campaign of 2026-11-05 ran for two days only, but it was never switched off here, so the
-- CRM kept charging it every day. The campaign gets its real last day, so nothing new is charged. Rows already written stay.
UPDATE ad_campaigns SET active = 0, end_date = '2026-11-06', updated_at = '2027-01-02T16:00:00.000Z' WHERE id = 1 AND start_date = '2026-11-05' AND end_date = '';
