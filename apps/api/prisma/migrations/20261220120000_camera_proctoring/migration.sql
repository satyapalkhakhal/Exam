-- Camera proctoring (docs/camera-proctoring.md): attempts can be PAUSED with the
-- time left saved, ended by an HOD (submit type PROCTOR), per-round camera
-- requirement, and camera snapshots stored in the object store.

-- CreateEnum
CREATE TYPE "ProctorSnapshotKind" AS ENUM ('START', 'PERIODIC', 'VIOLATION');

-- AlterEnum
ALTER TYPE "AttemptStatus" ADD VALUE 'PAUSED';

-- AlterEnum
ALTER TYPE "SubmitType" ADD VALUE 'PROCTOR';

-- AlterTable
ALTER TABLE "exam_rounds" ADD COLUMN     "camera_required" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "exam_attempts" ADD COLUMN     "pause_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pause_reason" TEXT,
ADD COLUMN     "paused_at" TIMESTAMPTZ(6),
ADD COLUMN     "paused_remaining_ms" INTEGER;

-- CreateTable
CREATE TABLE "proctor_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "attempt_id" UUID NOT NULL,
    "kind" "ProctorSnapshotKind" NOT NULL,
    "reason" TEXT,
    "object_key" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "taken_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proctor_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proctor_snapshots_attempt_id_taken_at_idx" ON "proctor_snapshots"("attempt_id", "taken_at");

-- AddForeignKey
ALTER TABLE "proctor_snapshots" ADD CONSTRAINT "proctor_snapshots_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "exam_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

