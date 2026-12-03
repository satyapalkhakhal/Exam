-- Drop the first resume/project upload feature (candidate_documents, from
-- 20261202090000_candidate_documents). It was replaced by the resume columns on
-- candidate_accounts and project_submissions
-- (20261202120000_resume_and_project_submissions) before reaching production;
-- only UAT ever held rows, all test uploads. Objects already written to the old
-- MinIO bucket are not touched by this migration.

-- DropForeignKey
ALTER TABLE "candidate_documents" DROP CONSTRAINT "candidate_documents_account_id_fkey";

-- DropTable
DROP TABLE "candidate_documents";

-- DropEnum
DROP TYPE "CandidateDocumentKind";
