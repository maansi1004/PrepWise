-- 9. REFERENCE / READ-LATER / ARCHIVED RESOURCE STATUSES -----------------------------------

CREATE TABLE IF NOT EXISTS "ResourceStatus" (
    "resourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'study',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceStatus_pkey" PRIMARY KEY ("resourceId"),
    CONSTRAINT "ResourceStatus_resourceId_fkey"
      FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ResourceStatus_userId_status_idx"
  ON "ResourceStatus"("userId", "status");
