-- Push-Spiegel (Issue #104). Rein ergänzend: neue Tabelle für das Push-Ziel
-- eines eigenen Repos. Vorhandene Daten bleiben unberührt; ohne Zeile wird
-- nichts übertragen.
-- CreateEnum
CREATE TYPE "PushTargetStatus" AS ENUM ('NEVER', 'OK', 'BEHIND', 'DIVERGED', 'FAILED');

-- CreateTable
CREATE TABLE "RepoPushTarget" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "username" TEXT,
    "tokenEnc" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "configuredById" TEXT,
    "status" "PushTargetStatus" NOT NULL DEFAULT 'NEVER',
    "branch" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastPushedCommit" TEXT,
    "lastRemoteCommit" TEXT,
    "lastError" TEXT,
    "sideBranch" TEXT,
    "sideBranchCommit" TEXT,
    "divergenceNote" TEXT,
    "pullRequestUrl" TEXT,
    "actionUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoPushTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RepoPushTarget_repoId_key" ON "RepoPushTarget"("repoId");

-- CreateIndex
CREATE INDEX "RepoPushTarget_configuredById_idx" ON "RepoPushTarget"("configuredById");

-- AddForeignKey
ALTER TABLE "RepoPushTarget" ADD CONSTRAINT "RepoPushTarget_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoPushTarget" ADD CONSTRAINT "RepoPushTarget_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

