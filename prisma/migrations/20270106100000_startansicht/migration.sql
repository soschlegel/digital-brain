-- Ruhige Startansicht und persönlicher Schalter „Ähnliches anzeigen“
-- (Paket ruhigheute, docs/komponenten/uebersicht.md, aehnliches.md).
-- Rein ergänzend: zwei Spalten mit Standardwert an UserPreference. Vorhandene
-- Zeilen bekommen die Standardwerte — für niemanden ändert sich ungefragt etwas
-- (volle Übersicht, „Ähnliches“ an).
-- AlterTable
ALTER TABLE "UserPreference" ADD COLUMN "startView" TEXT NOT NULL DEFAULT 'alles',
ADD COLUMN "similarShown" BOOLEAN NOT NULL DEFAULT true;
