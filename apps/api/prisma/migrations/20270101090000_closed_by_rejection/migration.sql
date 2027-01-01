-- A later-round entry made not eligible because the person was rejected in an earlier
-- round. Told apart from HR's own Eligible switch so undoing the rejection reopens it.
ALTER TABLE "candidates" ADD COLUMN "closed_by_rejection" BOOLEAN NOT NULL DEFAULT false;
