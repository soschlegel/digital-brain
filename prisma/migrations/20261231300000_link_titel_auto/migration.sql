-- Merkmal „Titel automatisch gewählt“ (Paket linktitel, docs/komponenten/links.md).
-- Rein ergänzend. Bestand: Titel, die ein früherer Abruf aus dem Seitentitel
-- übernommen hat, gelten als automatisch — sie ändern sich dadurch nicht,
-- erst ein späterer Abruf („Neu abrufen“) darf sie verbessern. Titel aus der
-- Adresse erkennt der Code selbst (Vergleich mit titleFromUrl).
ALTER TABLE "Bookmark" ADD COLUMN "titleAuto" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Bookmark"
SET "titleAuto" = true
WHERE "contentTitle" IS NOT NULL
  AND "title" = btrim(left("contentTitle", 200));
