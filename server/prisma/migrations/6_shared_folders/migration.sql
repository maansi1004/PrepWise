-- 10. PUBLIC SHAREABLE FOLDER LINKS & CLONE PACKS -----------------------------------------

CREATE TABLE IF NOT EXISTS "SharedFolder" (
    "token" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SharedFolder_pkey" PRIMARY KEY ("token"),
    CONSTRAINT "SharedFolder_categoryId_key" UNIQUE ("categoryId"),
    CONSTRAINT "SharedFolder_categoryId_fkey"
      FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SharedFolder_userId_idx"
  ON "SharedFolder"("userId");
