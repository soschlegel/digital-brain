-- API-Key darf per MCP Topics anlegen (enge Ausnahme von Regel 5).
-- Rein ergänzend: Standard "aus" — bestehende Keys gewinnen nichts dazu.
ALTER TABLE "ApiKey" ADD COLUMN "topicCreate" BOOLEAN NOT NULL DEFAULT false;
