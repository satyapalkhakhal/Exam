-- A Super Admin decides which HODs may add off-campus drives (LinkedIn,
-- internal references) to their own department's rounds. Off by default.

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "can_add_drives" BOOLEAN NOT NULL DEFAULT false;
