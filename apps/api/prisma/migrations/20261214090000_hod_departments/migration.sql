-- BRD 2.0 HOD module: departments, the HOD admin role (one department each),
-- job profiles owned by a department, the face-to-face INTERVIEW round type and
-- the Exam details / Interview invite email templates.

-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'HOD';
ALTER TYPE "RoundType" ADD VALUE 'INTERVIEW';
ALTER TYPE "EmailTemplateKey" ADD VALUE 'EXAM_DETAILS';
ALTER TYPE "EmailTemplateKey" ADD VALUE 'INTERVIEW_INVITE';

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "departments_name_key" ON "departments" (lower("name"));

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "department_id" UUID;
ALTER TABLE "job_roles" ADD COLUMN "department_id" UUID;

CREATE INDEX "admin_users_department_id_idx" ON "admin_users"("department_id");
CREATE INDEX "job_roles_department_id_idx" ON "job_roles"("department_id");

ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "job_roles" ADD CONSTRAINT "job_roles_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An HOD always has a department; no other role has one. (Compared as text: a
-- new enum value cannot be used as a literal in the transaction that adds it.)
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_hod_department_check"
  CHECK (("role"::text = 'HOD') = ("department_id" IS NOT NULL));
