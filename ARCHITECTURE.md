# Architecture & design decisions

## Request flow
```
Browser ──(Supabase JS: sign in)──► Supabase Auth ──► access token (JWT)
   │
   └─ axios interceptor adds  Authorization: Bearer <jwt>
        ▼
   Express 5 ── createAuthMiddleware → supabase.auth.getUser(token) → req.user = { id, email }
        ▼
   controller → ownership-scoped Prisma query ──► Postgres (+ pgvector)
        └─ file bytes ──► Supabase Storage (public bucket)      └─ summaries / embeddings ──► Gemini
```

## Decisions

**Relational model with ownership by traversal.** Only `Subject` and `Task` carry `userId`; `Category` and `Resource` prove ownership through their parents (`where: { category: { subject: { userId } } }`). Fewer redundant columns, one place to enforce tenancy. Trade-off: every query must remember the join, so ownership is covered by dedicated cross-user tests. Other users' rows return **404, not 403**, so IDs can't be probed.

**Supabase owns identity.** There is no `User` table; `userId` is the `auth.users` id (no FK, since Prisma doesn't manage that schema). The API is stateless — token in a header, no cookies, no CSRF surface. Trade-off: deleting an auth user doesn't cascade to their data automatically.

**Bytes in a private bucket, metadata in Postgres.** The database stores only the object key (`storageKey`, `resources/<uuid>-<sanitised-name>`), never a URL. The bucket is private, so a leaked link can't be replayed forever: the API signs 1-hour URLs on the way out (`lib/presenter.js`, one batched request per response) and strips the key from every response. `GET …/file-url` issues a fresh link, and only after the same ownership query every other route uses. Signing failures degrade to `fileUrl: null` rather than breaking a list. Writes touching both systems are ordered so failures leave only harmless leftovers: upload first, then DB insert (and delete the file if the insert fails); on delete, DB first, then storage (best-effort). Subject/category deletes collect storage keys *before* the cascade, since Postgres cascades can't call storage.

**Upload validation.** Three independent checks before anything is stored: the extension must be on an allowlist, the file's leading bytes must match that type (PDF/PNG/JPEG/GIF/WebP signatures; OOXML = zip + the expected part name; text = valid UTF-8, no NULs), and the MIME type recorded is *ours*, never the browser's. HTML/SVG/executables are not on the list, which also rules out stored-XSS via served files.

**Revision dates have one writer.** `dateRevised` and `nextReviewDate` are only written by the rating endpoint, in a single update, and the database enforces `CHECK (("dateRevised" IS NULL) = ("nextReviewDate" IS NULL))`. The API rejects attempts to PATCH either date. This removed the older "Mark revised" path that could leave an item looking revised but unscheduled.

**Spaced repetition (simplified SM-2)** — pure function in `lib/scheduler.js`. Per resource: `easeFactor` (starts 2.5, floor 1.3), `intervalDays`, `nextReviewDate`. *Again* → 1 day, ease −0.2. *Hard* → interval×ease, ease −0.15. *Good* → interval×ease. *Easy* → interval×ease, ease +0.15. First review always 1 day. "Due" = `nextReviewDate IS NULL OR <= now`, never-scheduled first.

**Semantic search.** PDF text (or a note's title/topic/content) is split into ≤800-char chunks on paragraph boundaries, falling back to sentences, then hard slices, so no chunk exceeds the limit and sentences are rarely cut — and PDF text with single newlines still chunks well. Each chunk gets a 768-dim Gemini embedding (batched, 50/request) stored in `ResourceChunk.embedding vector(768)`. Search embeds the query with the *query* task type, orders by cosine distance (`<=>`), and keeps the best chunk per resource, so a long PDF appears once with the passage that matched. Ownership is enforced inside the raw SQL (`WHERE s."userId" = …`).
* Indexing runs **after** the upload response (fire-and-forget, tracked so shutdown and tests can await it). A durable queue (retries, concurrency control) is the next step if jobs ever need to survive a crash.
* **Concurrency:** each job first takes `indexVersion = indexVersion + 1` (atomic `UPDATE … RETURNING`), does the slow embedding work outside any transaction, then writes inside a transaction that locks the resource row (`FOR UPDATE`) and checks its version is still the newest. A slow older job therefore cannot overwrite a newer one, and a resource deleted mid-job is skipped without a foreign-key error.
* Embeddings are computed **before** deleting old chunks, so an API outage never wipes an existing index.
* Capped at 150 chunks per resource to protect free-tier quotas.

**AI is an enhancement, never a dependency.** Uploads and edits always succeed when AI fails. The AI layer distinguishes *nothing to summarise* (ok, empty) from *the service failed* (`ok: false` → `503 AI_UNAVAILABLE` on user-initiated actions) and from *over budget* (`429 AI_QUOTA_EXCEEDED`). Model names are environment variables because providers retire them frequently.

**Cost control.** Every Gemini request is counted in `AiUsage` per user and globally per UTC day. A reservation increments both counters in one transaction with a conditional `UPSERT … WHERE calls + n <= limit`, so concurrent requests can't overshoot and a denied request consumes nothing. Embedding batches count one unit per 50 chunks. Limits live in the database, so they survive restarts and work across instances.

**Abuse protection.** `express-rate-limit` per IP for all `/api` traffic, and per *user* (keyed after auth) for uploads and the AI routes. Every failure uses one body shape, `{ error, code }`, produced by `res.fail`, so clients never parse ad-hoc errors.

**Testability.** `createApp({ auth })` takes the auth middleware as a dependency, so tests run the real app with two fake users. Supabase clients are created lazily so importing a module never needs credentials.
