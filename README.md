# PrepAll

A personal interview-prep organizer. Store notes, links, PDFs and images by **Subject → Category → Resource**, track what you've revised with a **spaced-repetition** queue, plan days with a **task list**, and find things with **keyword** or **semantic (by-meaning)** search. Uploaded PDFs get an AI-suggested topic and summary.

```
client/   React 19 + Vite            (Supabase Auth in the browser)
server/   Express 5 + Prisma 6       (verifies the Supabase JWT on every request)
          Postgres + pgvector        (Supabase)   ·  Supabase Storage (files)  ·  Gemini (summaries, embeddings)
```

## Features

| Area | What it does |
|---|---|
| Auth | Email/password via Supabase Auth. The API trusts only a verified `Authorization: Bearer <jwt>`. |
| Organise | Subjects → categories → resources (note, link, file, any mix). Rename/delete at every level. |
| Files | Upload up to **50MB** (PDF, png/jpg/gif/webp, docx/pptx/xlsx, txt/md/csv). Contents are verified, not just the file name. Files live in a **private** bucket and are only reachable through short-lived signed links the API issues after an ownership check. Deleting a resource, category or subject also deletes the files. |
| AI on PDFs | On upload: suggested topic (only if you left it blank) + 2–3 sentence summary. A "Get summary" button retries later and also rebuilds the search index. Gemini usage is capped per user and globally per day (`GET /api/ai/usage`). |
| Search | **Keyword** (title/topic) and **By meaning** (pgvector cosine similarity over paragraph-aware chunks, best chunk shown as the reason for the match). |
| Revision | SM-2-style scheduler. Rate each due item *Again / Hard / Good / Easy* (on the Revise page or via **Rate recall** on any resource); the interval and ease factor adapt per resource. Rating is the only way to record a revision, and the database guarantees the revised date and next-review date always move together. |
| Tasks | Date-grouped checklist with tick boxes, edit and delete. |

## Setup

### 1. Supabase
1. Create a project.
2. **Storage** → new bucket named `resources`, **Private** (leave "Public bucket" off). Files are served through signed URLs only.
3. **Authentication → Sign In / Providers → Email**: for local dev, turn off *Confirm email* (otherwise the register page tells users to check their inbox).
4. Copy from **Project Settings → API**: project URL, `anon` key, `service_role` key. Copy the database connection string from the **Connect** button.

### 2. Gemini
Create a free key at https://aistudio.google.com/apikey.

### 3. Environment files
```bash
cp server/.env.example server/.env     # fill in every value
cp client/.env.example client/.env     # fill in the three VITE_ values
```

### 4. Install, migrate, run
```bash
cd server
npm install
npx prisma migrate deploy      # applies prisma/migrations/0_init (enables pgvector, creates all tables)
npm run dev                    # http://localhost:5000

# second terminal
cd client
npm install
npm run dev                    # http://localhost:5173
```

> **Upgrading from the previous version (public bucket)?** Run `npx prisma migrate deploy` to apply `1_security_hardening`. It converts each stored public URL into a storage key (existing files keep working), makes any "Mark revised" history consistent with the scheduler, and adds the new constraint, indexes and usage table. Then, in Supabase, switch the `resources` bucket to **Private** — until you do, old public URLs still resolve for anyone who has them.
>
> **Database from before `0_init`?** `0_init` is a clean baseline. The simplest path is a fresh Supabase project. To keep your data instead, make sure the tables match, then `npx prisma migrate resolve --applied 0_init` before `migrate deploy`.

## Tests

```bash
# server: needs a throwaway Postgres WITH pgvector. The database name must end in _test (it is wiped each run).
docker run -d --name prepall-test-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=prepall_test -p 5433:5432 pgvector/pgvector:pg16
cd server && npx prisma generate
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/prepall_test npm test

# client
cd client && npm test && npm run build
```

What the suites cover:

* **Unit** – scheduler math, chunking (size guarantees, PDF-style text), storage-key sanitising, upload validation (extension allowlist + magic bytes, spoofed names/MIME types), URL normalising, Gemini JSON parsing, embedding batching, real PDF text extraction.
* **API integration** (real Postgres + pgvector; Supabase Storage and Gemini are replaced by in-memory fakes) – every endpoint, validation, 401/404/409/413 paths, ownership isolation between two users, upload + AI enrichment, orphan-file cleanup, cascade storage cleanup, semantic indexing/search ranking, spaced-repetition flow, tasks.
* **Security** – private-file access and ownership of signed links, key/URL leak checks on every endpoint, upload rejection before storage, revision-date consistency (including the database constraint), indexing races (slow old job vs fast new job, deleted mid-job), AI quota (per-user, global, atomic), rate limits, error shape, expired-token handling on every route.
* **Migration** – applies `0_init`, loads pre-upgrade-shaped data, applies `1_security_hardening`, and checks the data survived correctly.
* **Contract** – scans the client source for every `api.*` call and asserts the server has that route.
* **Client** – every page (render, create/edit/delete flows, errors, search modes, rating URLs), auth pages, route guards, axios token interceptor.

## API reference

All routes except `/api/health` need `Authorization: Bearer <supabase access token>`.

| Method & path | Purpose |
|---|---|
| `GET /api/health` · `GET /api/me` | liveness · current user |
| `GET/POST /api/subjects` · `PATCH/DELETE /api/subjects/:id` | subjects |
| `GET/POST /api/subjects/:subjectId/categories` · `PATCH/DELETE …/:id` | categories |
| `GET/POST /api/categories/:categoryId/resources` | list · create (JSON or multipart with `file`). Responses carry a signed `fileUrl`, never a storage key. |
| `PATCH/DELETE /api/categories/:categoryId/resources/:id` | edit (title/topic/content/url) · delete (+ stored file) |
| `GET …/resources/:id/file-url` | fresh signed download link (1 hour) after an ownership check |
| `POST …/resources/:id/summarize` | (re)generate summary + rebuild search index for a PDF |
| `POST …/resources/:id/rate` `{rating}` | `again \| hard \| good \| easy` |
| `GET /api/revision` | resources due now |
| `GET /api/ai/usage` | your Gemini requests used today, the limit, and when it resets |
| `GET /api/search?q=` · `GET /api/search/semantic?q=` | keyword · by-meaning |
| `GET/POST /api/tasks` · `PATCH /api/tasks/:id` · `PATCH /api/tasks/:id/toggle` · `DELETE /api/tasks/:id` | tasks |

Errors always look like `{ "error": "human message", "code": "MACHINE_CODE" }`:

| Status | `code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | bad input (also: trying to set revision dates by hand) |
| 401 | `UNAUTHENTICATED` | missing, invalid or expired token |
| 404 | `NOT_FOUND` | doesn't exist **or isn't yours** |
| 409 | `CONFLICT` | duplicate name |
| 413 | `FILE_TOO_LARGE` | over 50MB |
| 415 | `UNSUPPORTED_FILE_TYPE` | extension not allowed, or contents don't match it |
| 422 | `UNPROCESSABLE` | PDF has no extractable text / no summary produced |
| 429 | `RATE_LIMITED` · `AI_QUOTA_EXCEEDED` | too many requests · daily Gemini limit reached |
| 502 / 503 | `UPSTREAM_ERROR` · `AI_UNAVAILABLE` | storage or AI service failed |

Rate limits (per IP: 600 requests / 15 min; per user: 30 uploads / hour, 60 AI calls / 15 min) are set in `server/src/middleware/rateLimit.js`. Set `TRUST_PROXY=1` when running behind a reverse proxy so limits see real client IPs.

## Troubleshooting

* **`type "vector" does not exist`** – the extension must live in the `public` schema: `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;`
* **`EPERM … query_engine-windows.dll.node`** (Windows) – a running server holds the file. Stop it, then `npx prisma generate`.
* **Prisma can't reach `db.<ref>.supabase.co`** – the direct host is IPv6-only on some plans/networks. Use the *Session pooler* connection string from the Connect panel instead.
* **Summaries/embeddings never appear** – check the server log for `AI enrichment failed` / `Embedding failed`. Model names are retired often; set `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` in `server/.env` (no code change needed).
* **"little or no extractable text"** – the PDF is scanned or image-based; there is no text layer to read (OCR is not included). Very small PDFs (under ~4KB) also fail in the bundled `pdf-parse` reader; real documents are not affected.
* **`Invalid key` on upload** – fixed: file names are sanitised for the storage key; the original name is kept for display.
* **Upload rejected with 415** – only the types listed under Features are accepted, and the file's real contents must match its extension (a renamed `.exe` or `.html` is refused). To allow another format, add it to `ALLOWED_TYPES` in `server/src/lib/fileValidation.js` with a content check.
* **File link says "link unavailable"** – the API couldn't create a signed URL (Storage outage, or the bucket/key doesn't exist). Reload; if it persists, check the server log for `Could not sign file URLs`.
* **Old files 404 after the upgrade** – the migration derives keys from the old public URLs. If a row's URL didn't follow Supabase's `/object/public/<bucket>/<key>` shape, its `storageKey` is empty; re-upload that file.
* **429 `AI_QUOTA_EXCEEDED`** – you hit `AI_DAILY_LIMIT_PER_USER` (or the global cap). It resets at midnight UTC; raise the limits in `server/.env` if needed.

See `ARCHITECTURE.md` for the design decisions and trade-offs.
