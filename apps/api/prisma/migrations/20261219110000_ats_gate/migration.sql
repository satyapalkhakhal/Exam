-- ATS screening gate per application. Existing applications are not gated
-- (ats_required = false); the API sets it for applications added from now on.

-- CreateEnum
CREATE TYPE "AtsVerdict" AS ENUM ('SHORTLIST', 'REJECT', 'OVERRIDE');

-- AlterTable
ALTER TABLE "candidates" ADD COLUMN "ats_required" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "ats_verdict" "AtsVerdict",
ADD COLUMN "ats_score" INTEGER,
ADD COLUMN "ats_checked_at" TIMESTAMPTZ(6);
