-- Verwaiste Verknüpfungen merken sich ihre frühere Aufgabe
-- (lib/tasks/sync.ts, docs/komponenten/aufgaben.md#verknüpfte-projekte): Bei
-- mehreren verschwundenen Zeilen mit gleichem Wortlaut bekommt so jede
-- zurückkehrende ihren eigenen Satz. Rein ergänzend; schon verwaiste behalten
-- NULL und bleiben zusammen wie bisher.

-- AlterTable
ALTER TABLE "TaskPlaceLink" ADD COLUMN "formerTaskId" TEXT;
