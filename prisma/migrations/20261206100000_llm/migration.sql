-- KI-Auswertung mit eigenen LLM-Endpunkten (Issue #57, Stufe 1). Rein
-- ergänzend: neue Tabellen für Endpunkte, Zuweisung je Ort, Verbrauch und
-- automatisch erzeugte Kurzfassungen. Vorhandene Daten bleiben unberührt;
-- ohne Zuweisung nutzt kein Ort ein LLM (Standard: keine KI-Auswertung).

-- CreateEnum
CREATE TYPE "LlmProvider" AS ENUM ('OPENAI_COMPATIBLE', 'ANTHROPIC');

-- CreateEnum
CREATE TYPE "LlmLocation" AS ENUM ('LOCAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "SummaryOrigin" AS ENUM ('RULES', 'LLM');

-- CreateTable
CREATE TABLE "LlmEndpoint" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" "LlmProvider" NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "apiKeyEnc" TEXT,
    "location" "LlmLocation" NOT NULL,
    "supportsVision" BOOLEAN NOT NULL DEFAULT false,
    "contextChars" INTEGER NOT NULL DEFAULT 24000,
    "maxOutputTokens" INTEGER NOT NULL DEFAULT 1024,
    "timeoutSeconds" INTEGER NOT NULL DEFAULT 120,
    "maxConcurrent" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "selectable" BOOLEAN NOT NULL DEFAULT true,
    "lastOkAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastError" TEXT,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "retryAfter" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmAssignment" (
    "id" TEXT NOT NULL,
    "placeKey" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "endpointId" TEXT,
    "answers" BOOLEAN NOT NULL DEFAULT true,
    "summaries" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmUsage" (
    "endpointId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "feature" TEXT NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LlmUsage_pkey" PRIMARY KEY ("endpointId","day","feature")
);

-- CreateTable
CREATE TABLE "SourceSummary" (
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "origin" "SummaryOrigin" NOT NULL,
    "summary" TEXT,
    "keywords" TEXT[],
    "endpointId" TEXT,
    "endpointName" TEXT,
    "model" TEXT,
    "generatedAt" TIMESTAMP(3),
    "sourceHash" TEXT,
    "sourceFingerprint" TEXT,
    "sourceChars" INTEGER NOT NULL DEFAULT 0,
    "attemptHash" TEXT,
    "attemptSourceAt" TIMESTAMP(3),
    "attemptAt" TIMESTAMP(3),
    "attemptError" TEXT,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceSummary_pkey" PRIMARY KEY ("sourceType","sourceId","origin")
);

-- CreateIndex
CREATE UNIQUE INDEX "LlmEndpoint_name_key" ON "LlmEndpoint"("name");

-- CreateIndex
CREATE UNIQUE INDEX "LlmAssignment_placeKey_key" ON "LlmAssignment"("placeKey");

-- CreateIndex
CREATE INDEX "LlmAssignment_endpointId_idx" ON "LlmAssignment"("endpointId");

-- CreateIndex
CREATE INDEX "LlmAssignment_projectId_idx" ON "LlmAssignment"("projectId");

-- AddForeignKey
ALTER TABLE "LlmAssignment" ADD CONSTRAINT "LlmAssignment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmAssignment" ADD CONSTRAINT "LlmAssignment_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmAssignment" ADD CONSTRAINT "LlmAssignment_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "LlmEndpoint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmUsage" ADD CONSTRAINT "LlmUsage_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "LlmEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

