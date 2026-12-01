-- What the events read in organisers' press releases need beyond scripts/propositions.sql and propositions-b.sql
-- (src/propositions.ts `enregistrerCommunique`, POST /propositions/communique). Run ONCE, after them:
-- npx wrangler d1 execute rundata-transports --remote --file scripts/propositions-communique.sql
-- (a second run stops at the ALTER, the column being there: nothing is lost).
--
-- origine: NULL for a proposal sent with the form; « communique:2026-12-01 » for an event read in a press release an
-- organiser sent to rundata.re, received that day (La Réunion's). Such a row has no e-mail, no public contact and no
-- secret link given to anyone; it waits for the moderation like any other. Additive: the table is not rebuilt, and the
-- code reads the table with or without the column.
ALTER TABLE propositions ADD COLUMN origine TEXT;
