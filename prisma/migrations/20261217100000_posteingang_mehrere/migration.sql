-- Posteingang: mehrere Postfächer je Nutzer. Rein ergänzend: Die
-- Eindeutigkeit je Nutzer fällt weg (stattdessen je Nutzer + Postfach, d. h.
-- Host + Benutzer — bisher gab es höchstens eine Zeile je Nutzer, die neue
-- Eindeutigkeit ist also auf vorhandenen Daten erfüllt). Neu: Bezeichnung und
-- Fehler der letzten Prüfung. Vorhandene Postfächer bekommen als Bezeichnung
-- den Benutzernamen (sonst den Host), auf 60 Zeichen gekürzt.

-- DropIndex
DROP INDEX "MailAccount_userId_key";

-- AlterTable
ALTER TABLE "MailAccount" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lastError" TEXT;

UPDATE "MailAccount" SET "label" = LEFT(CASE WHEN "username" <> '' THEN "username" ELSE "host" END, 60) WHERE "label" = '';

-- CreateIndex
CREATE INDEX "MailAccount_userId_idx" ON "MailAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MailAccount_userId_mailboxKey_key" ON "MailAccount"("userId", "mailboxKey");
