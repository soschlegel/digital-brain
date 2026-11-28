-- CreateEnum
CREATE TYPE "IndexState" AS ENUM ('PENDING', 'INDEXED', 'UNSUPPORTED', 'FAILED');

-- CreateTable
CREATE TABLE "IndexStatus" (
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "state" "IndexState" NOT NULL,
    "message" TEXT,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "sourceUpdatedAt" TIMESTAMP(3),
    "indexedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexStatus_pkey" PRIMARY KEY ("sourceType","sourceId")
);
