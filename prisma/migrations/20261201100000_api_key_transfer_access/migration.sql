-- Eigenes Recht eines API-Keys an der Transfer-Ablage (Issue #19), unabhängig
-- von den Projekt-Scopes. Standard: aus.
CREATE TYPE "TransferAccess" AS ENUM ('NONE', 'SEND', 'READ_SEND');

ALTER TABLE "ApiKey" ADD COLUMN "transferAccess" "TransferAccess" NOT NULL DEFAULT 'NONE';

-- Übergang: Bisher durfte jeder Key mit Schreibrecht (WRITE-Scope) über MCP
-- Texte an die eigenen Geräte schicken (send_to_devices). Diese Keys behalten
-- das Ablegen; Lesen bekommt kein vorhandener Key.
UPDATE "ApiKey" SET "transferAccess" = 'SEND'
WHERE "id" IN (SELECT DISTINCT "apiKeyId" FROM "ApiKeyScope" WHERE "access" = 'WRITE');
