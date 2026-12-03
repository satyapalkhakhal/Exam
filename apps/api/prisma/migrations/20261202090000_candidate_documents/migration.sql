-- Student resume / project uploads (bytes in MinIO, one row per account and kind).
CREATE TYPE "CandidateDocumentKind" AS ENUM ('RESUME', 'PROJECT');

CREATE TABLE "candidate_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account_id" UUID NOT NULL,
    "kind" "CandidateDocumentKind" NOT NULL,
    "object_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "candidate_documents_account_id_kind_key" ON "candidate_documents"("account_id", "kind");

ALTER TABLE "candidate_documents" ADD CONSTRAINT "candidate_documents_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "candidate_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
