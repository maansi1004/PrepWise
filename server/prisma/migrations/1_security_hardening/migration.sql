-- 1. PRIVATE STORAGE -------------------------------------------------------------------
-- Resources used to store a public URL (filePath). Store only the object key instead and
-- let the API hand out short-lived signed URLs after an ownership check.
ALTER TABLE "Resource" ADD COLUMN "storageKey" TEXT;

-- Public URLs look like <base>/storage/v1/object/public/<bucket>/<key>
UPDATE "Resource"
SET "storageKey" = substring("filePath" from '/object/public/[^/]+/(.*)$')
WHERE "filePath" IS NOT NULL;

ALTER TABLE "Resource" DROP COLUMN "filePath";

-- 2. REVISION SCHEDULING STAYS IN SYNC -------------------------------------------------
-- Older builds let "Mark revised" set dateRevised without scheduling anything.
-- Treat those as a review on that date with a 1-day interval...
UPDATE "Resource" SET "intervalDays" = 1
WHERE "dateRevised" IS NOT NULL AND "nextReviewDate" IS NULL AND "intervalDays" = 0;

UPDATE "Resource" SET "nextReviewDate" = "dateRevised" + make_interval(days => "intervalDays")
WHERE "dateRevised" IS NOT NULL AND "nextReviewDate" IS NULL;

UPDATE "Resource" SET "dateRevised" = "createdAt"
WHERE "dateRevised" IS NULL AND "nextReviewDate" IS NOT NULL;

-- ...then make the two columns impossible to desynchronise.
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_revision_in_sync"
  CHECK (("dateRevised" IS NULL) = ("nextReviewDate" IS NULL));

-- 3. INDEXING RACE ---------------------------------------------------------------------
-- Every indexing job takes a version; only the newest job may write chunks.
ALTER TABLE "Resource" ADD COLUMN "indexVersion" INTEGER NOT NULL DEFAULT 0;

-- 4. INDEXES ---------------------------------------------------------------------------
CREATE INDEX "Resource_categoryId_idx" ON "Resource"("categoryId");
CREATE INDEX "Resource_nextReviewDate_idx" ON "Resource"("nextReviewDate");
CREATE INDEX "ResourceChunk_resourceId_idx" ON "ResourceChunk"("resourceId");

-- 5. AI USAGE / COST CONTROL -----------------------------------------------------------
CREATE TABLE "AiUsage" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("userId","day")
);
