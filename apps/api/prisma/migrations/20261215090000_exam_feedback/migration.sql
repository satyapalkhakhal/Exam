-- BRD 2.0 post-exam candidate feedback: one optional row per submitted attempt,
-- one column per answer so it can be summarised and exported across candidates.

-- CreateEnum
CREATE TYPE "FeedbackDifficulty" AS ENUM ('TOO_EASY', 'JUST_RIGHT', 'TOO_HARD');

-- CreateTable
CREATE TABLE "exam_feedback" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "attempt_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "overall_rating" SMALLINT NOT NULL,
    "difficulty" "FeedbackDifficulty" NOT NULL,
    "time_enough" BOOLEAN NOT NULL,
    "technical_issues" BOOLEAN NOT NULL,
    "technical_issue_details" TEXT,
    "comments" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_feedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "exam_feedback_overall_rating_check" CHECK ("overall_rating" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE UNIQUE INDEX "exam_feedback_attempt_id_key" ON "exam_feedback"("attempt_id");
CREATE INDEX "exam_feedback_candidate_id_idx" ON "exam_feedback"("candidate_id");
CREATE INDEX "exam_feedback_created_at_idx" ON "exam_feedback"("created_at");

-- AddForeignKey
ALTER TABLE "exam_feedback" ADD CONSTRAINT "exam_feedback_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "exam_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exam_feedback" ADD CONSTRAINT "exam_feedback_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
