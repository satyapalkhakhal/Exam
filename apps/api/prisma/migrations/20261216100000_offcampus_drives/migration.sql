-- BRD 2.0: a drive without a college is an off-campus drive (LinkedIn, internal
-- references). NULL college ids never collide in drives_round_college_batch_key,
-- so off-campus drives get their own unique index per round and batch.

-- AlterTable
ALTER TABLE "drives" ALTER COLUMN "college_id" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "drives_round_offcampus_batch_key" ON "drives"("round_id", lower("batch")) WHERE "college_id" IS NULL;
