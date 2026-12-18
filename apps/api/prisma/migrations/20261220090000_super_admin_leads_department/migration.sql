-- A Super Admin may also lead one department (optional). An HOD still always
-- has a department and an Evaluator never has one.
ALTER TABLE "admin_users" DROP CONSTRAINT "admin_users_hod_department_check";
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_hod_department_check"
  CHECK (
    ("role"::text = 'HOD' AND "department_id" IS NOT NULL)
    OR "role"::text = 'SUPER_ADMIN'
    OR ("role"::text = 'EVALUATOR' AND "department_id" IS NULL)
  );
