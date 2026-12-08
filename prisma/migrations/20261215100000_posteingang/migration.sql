-- Posteingang: E-Mails per IMAP ansehen und als Notiz übernehmen. Rein
-- ergänzend: zwei neue Tabellen, vorhandene Daten bleiben unberührt. Ohne
-- Zeile in MailAccount gibt es keinen Posteingang. Mail-Inhalte liegen nie
-- in der Datenbank, nur die Zuordnung „übernommen → Notiz“ als Prüfwerte.
-- CreateTable
CREATE TABLE "MailAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "username" TEXT NOT NULL,
    "passwordEnc" TEXT NOT NULL,
    "folders" JSONB NOT NULL DEFAULT '[]',
    "mailboxKey" TEXT NOT NULL,
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailImport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mailboxKey" TEXT NOT NULL,
    "messageKey" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailAccount_userId_key" ON "MailAccount"("userId");

-- CreateIndex
CREATE INDEX "MailImport_userId_mailboxKey_messageKey_idx" ON "MailImport"("userId", "mailboxKey", "messageKey");

-- CreateIndex
CREATE INDEX "MailImport_noteId_idx" ON "MailImport"("noteId");

-- AddForeignKey
ALTER TABLE "MailAccount" ADD CONSTRAINT "MailAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailImport" ADD CONSTRAINT "MailImport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailImport" ADD CONSTRAINT "MailImport_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;
