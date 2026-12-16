-- BRD 2.0: candidates also come from LinkedIn and internal references, not only campus drives.

-- CreateEnum
CREATE TYPE "CandidateSource" AS ENUM ('CAMPUS', 'LINKEDIN', 'INTERNAL_REFERENCE');

-- AlterTable
ALTER TABLE "candidates" ADD COLUMN "source" "CandidateSource" NOT NULL DEFAULT 'CAMPUS',
ADD COLUMN "source_detail" TEXT;
