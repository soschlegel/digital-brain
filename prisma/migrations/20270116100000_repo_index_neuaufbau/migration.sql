-- „Index neu aufbauen“ erneuert alle Abschnitte eines Repos, die älter sind als dieser Zeitpunkt (Issue #192). Rein ergänzend.
ALTER TABLE "Repo" ADD COLUMN "indexRebuildAt" TIMESTAMP(3);
