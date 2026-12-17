-- Job description on every job profile (required by the API for new and edited
-- profiles; existing ones start empty), and the resume text cached for ATS scoring.

-- AlterTable
ALTER TABLE "job_roles" ADD COLUMN "description" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "candidate_accounts" ADD COLUMN "resume_text" TEXT;
