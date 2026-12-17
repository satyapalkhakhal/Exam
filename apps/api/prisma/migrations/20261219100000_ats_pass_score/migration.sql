-- ATS cut-off per job profile: resumes scoring below it are shown as Reject.

-- AlterTable
ALTER TABLE "job_roles" ADD COLUMN "ats_pass_score" INTEGER NOT NULL DEFAULT 50;
