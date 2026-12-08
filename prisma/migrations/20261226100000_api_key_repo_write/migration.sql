-- API-Key darf per MCP in Repos committen (enge Ausnahme von Regel 5, 5b).
-- Rein ergänzend: Standard "aus" — bestehende Keys gewinnen nichts dazu.
ALTER TABLE "ApiKey" ADD COLUMN "repoWrite" BOOLEAN NOT NULL DEFAULT false;
