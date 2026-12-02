-- Sicherung nach GitHub (Issue #69). Rein ergänzend: neue Tabelle für das
-- Sicherungsziel je Projekt bzw. Topic. Vorhandene Daten bleiben unberührt;
-- ohne Zeile wird nichts gesichert.
-- CreateEnum
CREATE TYPE "GithubBackupStatus" AS ENUM ('NEVER', 'OK', 'FAILED');

-- CreateTable
CREATE TABLE "GithubBackupTarget" (
    "id" TEXT NOT NULL,
    "placeKey" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "repoOwner" TEXT NOT NULL,
    "repoName" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT 'main',
    "tokenEnc" TEXT NOT NULL,
    "configuredById" TEXT,
    "status" "GithubBackupStatus" NOT NULL DEFAULT 'NEVER',
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastCommit" TEXT,
    "lastChanged" BOOLEAN,
    "lastError" TEXT,
    "lastSkipped" TEXT[],
    "lastSkippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GithubBackupTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GithubBackupTarget_placeKey_key" ON "GithubBackupTarget"("placeKey");

-- CreateIndex
CREATE INDEX "GithubBackupTarget_projectId_idx" ON "GithubBackupTarget"("projectId");

-- CreateIndex
CREATE INDEX "GithubBackupTarget_configuredById_idx" ON "GithubBackupTarget"("configuredById");

-- AddForeignKey
ALTER TABLE "GithubBackupTarget" ADD CONSTRAINT "GithubBackupTarget_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GithubBackupTarget" ADD CONSTRAINT "GithubBackupTarget_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GithubBackupTarget" ADD CONSTRAINT "GithubBackupTarget_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

