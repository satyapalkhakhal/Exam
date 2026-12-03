-- Resume upload (every candidate) and PROJECT-round submissions.
-- Additive only: existing rounds become TEST, existing accounts have no resume.

-- CreateEnum
CREATE TYPE "RoundType" AS ENUM ('TEST', 'PROJECT');

-- AlterTable
ALTER TABLE "exam_rounds" ADD COLUMN "type" "RoundType" NOT NULL DEFAULT 'TEST';

-- AlterTable
ALTER TABLE "candidate_accounts"
  ADD COLUMN "resume_key" TEXT,
  ADD COLUMN "resume_file_name" TEXT,
  ADD COLUMN "resume_mime_type" TEXT,
  ADD COLUMN "resume_size" INTEGER,
  ADD COLUMN "resume_uploaded_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "project_submissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "candidate_id" UUID NOT NULL,
    "github_url" TEXT,
    "file_key" TEXT,
    "file_name" TEXT,
    "file_size" INTEGER,
    "file_uploaded_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "project_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_submissions_candidate_id_key" ON "project_submissions"("candidate_id");

-- AddForeignKey
ALTER TABLE "project_submissions" ADD CONSTRAINT "project_submissions_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
