-- Zugriffstokens je Repo. Rein ergänzend:
-- 1. AuditChannel REPO_TOKEN — Git über ein Repo-Token (Push im AuditLog).
-- 2. RepoToken — Token nur für Git an genau einem Repo. Gespeichert wird nur
--    der SHA-256 des Tokens. Ohne Zeile ändert sich nichts.
ALTER TYPE "AuditChannel" ADD VALUE 'REPO_TOKEN';

-- CreateTable
CREATE TABLE "RepoToken" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "access" "ScopeAccess" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepoToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RepoToken_tokenHash_key" ON "RepoToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RepoToken_repoId_userId_idx" ON "RepoToken"("repoId", "userId");

-- CreateIndex
CREATE INDEX "RepoToken_userId_idx" ON "RepoToken"("userId");

-- CreateIndex
CREATE INDEX "RepoToken_expiresAt_idx" ON "RepoToken"("expiresAt");

-- AddForeignKey
ALTER TABLE "RepoToken" ADD CONSTRAINT "RepoToken_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoToken" ADD CONSTRAINT "RepoToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
