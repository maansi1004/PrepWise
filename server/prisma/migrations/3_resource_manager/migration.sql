-- 7. UNIVERSAL RESOURCE MANAGER (PINNED FAVORITES) --------------------------------------

CREATE TABLE IF NOT EXISTS "PinnedResource" (
    "resourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pinnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PinnedResource_pkey" PRIMARY KEY ("resourceId"),
    CONSTRAINT "PinnedResource_resourceId_fkey"
      FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PinnedResource_userId_pinnedAt_idx"
  ON "PinnedResource"("userId", "pinnedAt");
