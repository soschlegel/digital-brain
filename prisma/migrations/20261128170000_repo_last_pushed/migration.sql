-- Git: Zeitpunkt des letzten Push (rein ergänzend).
ALTER TABLE "Repo" ADD COLUMN "lastPushedAt" TIMESTAMP(3);
