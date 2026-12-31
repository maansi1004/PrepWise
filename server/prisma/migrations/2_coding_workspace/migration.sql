-- 6. CODING WORKSPACE (LEETCODE 3-DAY PRACTICE TRACKER & PROJECT IDEAS SPACE) -----------

CREATE TABLE IF NOT EXISTS "CodingProblem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "platformUrl" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "pattern" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "solvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" TIMESTAMP(3),
    "nextReviewDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodingProblem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CodingProblem_userId_nextReviewDate_idx"
  ON "CodingProblem"("userId", "nextReviewDate");

CREATE TABLE IF NOT EXISTS "ProjectIdea" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "techStack" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "resources" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectIdea_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProjectIdea_userId_updatedAt_idx"
  ON "ProjectIdea"("userId", "updatedAt");
