-- Optional question difficulty (BRD 2.0 MCQ management). Existing questions stay unset.

-- CreateEnum
CREATE TYPE "QuestionDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- AlterTable
ALTER TABLE "questions" ADD COLUMN "difficulty" "QuestionDifficulty";
