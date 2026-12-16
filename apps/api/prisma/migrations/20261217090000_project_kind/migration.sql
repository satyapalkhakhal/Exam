-- A PROJECT round asks either for code (a folder/.zip and/or a GitHub link) or
-- for one document (PDF, Word, PowerPoint, Excel) for non-tech job profiles.
-- Existing rounds keep today's behaviour (CODE).

-- CreateEnum
CREATE TYPE "ProjectKind" AS ENUM ('CODE', 'DOCUMENT');

-- AlterTable
ALTER TABLE "exam_rounds" ADD COLUMN "project_kind" "ProjectKind" NOT NULL DEFAULT 'CODE';
