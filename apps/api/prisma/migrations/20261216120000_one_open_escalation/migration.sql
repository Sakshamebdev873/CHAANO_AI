-- At most one PENDING escalation per lead, so two saves (or a save and a handoff) racing past
-- openEscalation's check can never give the rep two cards: the second insert fails and the app keeps
-- the first. A partial index: Prisma's schema can't describe it, so it lives only in this migration.
-- If `prisma migrate dev` ever proposes `DROP INDEX "Escalation_one_pending_per_lead"`, delete that line.

-- Duplicates left by the old race: keep the newest PENDING one per lead, mark the older ones ESCALATED
-- (the worker only acts on PENDING, so they send nothing more).
UPDATE "Escalation" e
SET "status" = 'ESCALATED'
WHERE e."status" = 'PENDING'
  AND EXISTS (
    SELECT 1 FROM "Escalation" n
    WHERE n."leadId" = e."leadId"
      AND n."status" = 'PENDING'
      AND (n."createdAt", n."id") > (e."createdAt", e."id")
  );

CREATE UNIQUE INDEX "Escalation_one_pending_per_lead" ON "Escalation"("leadId") WHERE "status" = 'PENDING';
