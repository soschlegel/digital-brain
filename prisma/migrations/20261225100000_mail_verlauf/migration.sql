-- Posteingang: Schalter „Verläufe zusammenfassen“ je Person (rein ergänzend,
-- vorhandene Zeilen bekommen den Standard „an“).
ALTER TABLE "UserPreference" ADD COLUMN "mailThreads" BOOLEAN NOT NULL DEFAULT true;
