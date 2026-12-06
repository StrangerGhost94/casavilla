-- Answers already given to offline actions sent from a phone's outbox (so retries never create duplicates).
CREATE TABLE "outbox_receipts" (
    "key" TEXT NOT NULL,
    "user_id" INTEGER,
    "kind" TEXT NOT NULL,
    "result_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "outbox_receipts_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "outbox_receipts_created_at_idx" ON "outbox_receipts"("created_at");
