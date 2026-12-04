-- The Région Réunion's « COMMUNIQUÉ INFOROUTE » the team's script sends (src/inforoute.ts, POST /trafic/inforoute).
-- Run ONCE, before the version that writes them goes out (a second run changes nothing):
-- npx wrangler d1 execute rundata-transports --remote --file scripts/inforoute.sql
--
-- cle: the script's key (the day and time it was issued and its subject): the same communiqué sent twice is written
-- once. emis, fin: La Réunion's time, « 2026-12-04T11:15 ». routes, communes: JSON lists. texte: as the Région wrote it,
-- without the mailing's footer nor any link. Nothing about the sender nor the recipient. Forgotten 90 days after its end.
CREATE TABLE IF NOT EXISTS inforoute (
  id INTEGER PRIMARY KEY,
  t INTEGER NOT NULL,
  cle TEXT NOT NULL UNIQUE,
  emis TEXT NOT NULL,
  titre TEXT NOT NULL,
  routes TEXT NOT NULL,
  communes TEXT NOT NULL,
  texte TEXT NOT NULL,
  fin TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inforoute_fin ON inforoute (fin);
CREATE TRIGGER IF NOT EXISTS inforoute_oubli AFTER INSERT ON inforoute
BEGIN
  DELETE FROM inforoute WHERE fin < strftime('%Y-%m-%dT%H:%M', NEW.t, 'unixepoch', '+4 hours', '-90 days');
END;
