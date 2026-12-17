-- Phase 10: visit day, loan check, 7-day clock, consent log.
ALTER TABLE "Lead" ADD COLUMN "firstContactAt" TIMESTAMP(3),
ADD COLUMN "lastInboundAt" TIMESTAMP(3),
ADD COLUMN "visitAttendedAt" TIMESTAMP(3),
ADD COLUMN "visitFeedback" TEXT,
ADD COLUMN "objection" TEXT,
ADD COLUMN "followUpOptIn" BOOLEAN,
ADD COLUMN "monthlyIncome" INTEGER,
ADD COLUMN "existingEmi" INTEGER,
ADD COLUMN "savingsInr" INTEGER,
ADD COLUMN "affordability" TEXT,
ADD COLUMN "downPaymentGapInr" INTEGER;

CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "detail" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConsentRecord_leadId_at_idx" ON "ConsentRecord"("leadId", "at");

ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
