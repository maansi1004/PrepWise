# PrepAll — AI-Native Personal Knowledge, Resource & Study Desk

An editorial **"Field Notebook & Knowledge Desk"** workspace for managing scattered links, documents, code snippets, project ideas, and study decks in one place. Drop anything into your **Global Quick Capture Inbox (`Ctrl+K`)**, organize by **Space/Subject → Folder → 3×5 Resource Card**, pin favorites (`★`), browse everything in **All Resources**, render **Markdown & copyable code snippets**, ingest **14 file formats + public web links** with **Gemini Multimodal Vision OCR**, search by **keyword or semantic meaning (`pgvector`)**, and study with **RAG Q&A, AI Mock Interviews, Spaced Repetition, and a 3-Day Coding Hub**.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, Vite 7, React Router 7, Axios, Lucide Icons, Custom Stationery / Study-Desk Design System |
| **Authentication** | Supabase Auth (Email/Password JWTs verified statelessly on every API request) |
| **Backend API** | Node.js, Express 5, Multer (in-memory validated uploads), `express-rate-limit` |
| **Database & Vector Search** | PostgreSQL + **`pgvector`** (`vector(768)` cosine distance `<=>`), Prisma 6 ORM |
| **File Storage** | Supabase Storage (**Private** bucket served strictly via short-lived 1-hour signed URLs) |
| **AI & Multimodal** | Google Gemini API (`@google/genai` — text/vision summarization, OCR, 768-dim embeddings, RAG Q&A, mock interview generation & grading) |
| **Testing** | Vitest, Supertest, React Testing Library, JSDOM (227+ unit, API, security, migration, route-contract & UI tests) |

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Client["React 19 Study-Desk Client"]
    UI["Notebook · Folders · Index Cards\nRevise Deck · Interview Prep Studio · Planner"]
    SBAuth["Supabase Auth SDK"]
  end

  subgraph Server["Express 5 + Prisma 6 API"]
    AuthMW["JWT Verifier & Per-User Rate Limiters"]
    Ingest["Magic-Byte Validator + Zero-Dep Extractor\n(PDF / DOCX / PPTX / XLSX / TXT / MD / CSV)"]
    Ctrl["Ownership-Scoped Controllers\n& Atomic AI Quota Guard"]
  end

  subgraph Cloud["Data & AI Services"]
    PG[("Postgres + pgvector\nSubjects · Resources · Chunks · Tasks")]
    Store[("Supabase Private Bucket\n1-hr Signed File URLs")]
    Gemini["Gemini Multimodal + Embeddings\n(503 Backoff & Multi-Model Failover)"]
  end

  UI -- "Sign in" --> SBAuth
  UI -- "Bearer JWT" --> AuthMW --> Ctrl
  Ctrl --> Ingest
  Ctrl <--> PG
  Ctrl <--> Store
  Ctrl <--> Gemini
```

---

## Core Features

| Area | Capabilities |
|---|---|
| **Study-Desk UI** | Tactile ring-bound notebook sheet, hardcover bookcloth sidebar, sticky-note dashboard metrics, die-cut category folders, ruled 3×5 index cards with rubber-stamp review badges, `/` global search shortcut, and responsive mobile layout. |
| **Global Quick Capture, Web Clipper & Scratchpad** | **`Ctrl+K` Quick Capture modal**, a draggable **1-Click "Clip to PrepAll" Browser Bookmarklet** + `/capture?url=...&title=...&note=...` deep-link clipper (capturing highlighted webpage text straight to **Quick Inbox → Unsorted**), **1-click Move to Folder**, and an autosaving **Desk Scratchpad**. |
| **Public Shareable Folder Links** | Toggle **Share Folder** on any category to create a public read-only link (`/share/:token`) anyone can browse or export without logging in — complete with a 1-click **"Copy Folder to My PrepAll"** button to clone packs across accounts. |
| **Active-Recall Flip Mode & Desk Focus Timer** | Toggle **Active Recall (Flip Cards)** on **Revise** to hide answers behind **`Space` to Reveal** + **`1–4` keyboard grading**, paired with a persistent **25m / 45m / 5m Pomodoro Focus Timer** in the top folio bar. |
| **Reference / Read-Later vs. Revise Modes** | Cards support 4 workflow modes — **`To Read`** (*Read Later*, default for Quick Capture & Batch Links), **`Reference`** (plus **`★ Pinned Reference`**), **`In Revise`** (*Study*), and **`Archived`** — keeping API cheat sheets, articles, and bookmarks out of your flashcard queue unless you opt them into study or mark them for review. |
| **All Resources Library, Pins & Exports** | Cross-workspace **All Resources (`/library`)** explorer filterable by workflow status, media type (*★ Pinned, Links, Files & Docs, Images, Notes & Snippets*), and `#topic` tags, **Pinned & Read Later** strip on Dashboard, **Tab-Dump Batch Link Import**, and **1-click `.md` / `.json` export**. |
| **Markdown & Copyable Code Snippets** | Safe zero-XSS Markdown renderer inside cards supporting headings, checklists (`- [x]`), blockquotes, inline code, and fenced code blocks with a **1-click `Copy` button**. |
| **Structured Knowledge Base** | **Subjects → Categories → Resources** (rich notes, external links, attached files, or any combination) with inline rename, folder moves, and cascade delete across DB + cloud storage. |
| **Universal File & Web Link Ingestion** | Upload up to **50 MB** across **14 formats** (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.txt`, `.md`, `.csv`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.bmp`) **or paste any public `http/https` article or GitHub link**. Office & text files are parsed locally; public web articles are extracted via an **SSRF-hardened reader**; images and scanned PDFs fall back to **Gemini Multimodal Vision OCR**. |
| **AI Summaries & Auto-Tagging** | Every uploaded file gets a concise 2–3 sentence **AI Summary** sticky callout and an auto-suggested **Topic Highlight** (if left blank), plus on-demand **Get summary / Re-summarize**. |
| **Hybrid Search** | **Keyword** search across titles/topics and **By Meaning** semantic search powered by paragraph-aware chunking (`<= 800` chars) and `pgvector` cosine similarity, returning the exact matching passage. |
| **"Ask Your Notebook" (RAG Chat)** | Conversational Q&A grounded strictly in your saved notes, documents, and OCR'd diagrams—filterable by Subject or Category—with inline bracket citations (`[1]`), clickable source cards, and 1-click follow-up prompts. |
| **AI Mock Interviewer & Evaluator** | Generates realistic technical interview questions (*Mixed*, *Fundamentals*, or *Deep Dive & Trade-offs*) from any Subject or Folder, offers progressive hints, and grades your written answer (`1–10` score, *Strong / Solid / Needs Polish* verdict, strengths, missed edge cases, and a gold-standard model answer). |
| **1-Click Atomic Flashcards** | Distills long notes, PDFs, slide decks, or diagrams into bite-sized `Q: ...` active-recall cards inside the same folder, automatically indexed and queued for revision. |
| **SM-2 Spaced Repetition** | Adaptive recall scheduler (*Again / Hard / Good / Easy*) adjusting per-card `easeFactor` (floor `1.3`) and `intervalDays`, keeping *Hard / Again* cards flagged across Dashboard, Folders, Revise, and Tasks until mastered. |
| **Coding Hub (Practice + Project Ideas)** | Two-part coding workspace: **(1) LeetCode & DSA Practice Tracker** with problem notes, pattern tags, difficulty badges, and an automatic **3-day review loop**, and **(2) Project Ideas Space** to store build blueprints, tech stacks, stages (*Idea → Shipped*), and attached reference links/notes. |
| **Weekly Goals, Timed Reminders & Planner** | Dedicated **Weekly Goals** focus board + interactive **7-Day Week Strip**, **Timed Reminders** (`+1h / +3h / +6h / +1d / +3d` or custom date-time) that **pop live on-screen alerts & desktop notifications** at the set time (with 1-click *Snooze* & *Done*), **Marked for Revision** checklist, and a rotating **Daily Motivational Quote**. |

---

## Engineering & Security Highlights

- **Defense-in-Depth Upload & SSRF Validation**: Files are checked against an extension allowlist *and* binary magic-byte / OOXML structure signatures before touching cloud storage (with `maxOutputLength` zip-bomb budgets). Pasted URLs run through an **SSRF guard** blocking loopback, RFC-1918, link-local / cloud-metadata (`169.254.169.254`), private IPv6/IPv4-mapped DNS records, non-standard ports, and open-redirect hops.
- **Private Storage & Ownership-Scoped Tenancy**: Only opaque storage keys (`resources/<uuid>-<safe-name>`) are persisted in Postgres—never public URLs. Short-lived 1-hour signed URLs are batch-issued only after ownership traversal (`Subject.userId`), and the React client transparently refreshes stale file links after 50 minutes. Foreign resource IDs return **`404`** rather than `403` to prevent ID enumeration.
- **Race-Free Background Vector Indexing**: Embeddings run asynchronously after upload responses so saves stay snappy. Each indexing job claims a monotonically increasing `indexVersion` (`UPDATE ... RETURNING`), computes embeddings outside any DB transaction, then locks the resource row (`SELECT ... FOR UPDATE`) before writing chunks—guaranteeing a slow older job can never overwrite newer edits or orphan chunks on a deleted card.
- **Atomic AI Cost Controls & Upstream Resilience**: Every Gemini call reserves budget in `AiUsage` (per-user + global UTC daily caps) inside a single conditional SQL upsert (`WHERE calls + n <= limit`), preventing concurrent overshoot. Upstream `503 UNAVAILABLE` demand spikes trigger exponential backoff retries and automatic failover across modern Gemini Flash models while caching `404` retired IDs.
- **Database-Enforced Scheduler Invariants**: A PostgreSQL `CHECK (("dateRevised" IS NULL) = ("nextReviewDate" IS NULL))` constraint guarantees revision history and next-review timestamps can never drift out of sync.

---

## Local Setup & Running the Project

### 1. Prerequisites
- **Node.js** `v20+` (or `v18.18+`)
- A **Supabase** project ([supabase.com](https://supabase.com))
- A **Google Gemini API Key** ([aistudio.google.com/apikey](https://aistudio.google.com/apikey))

### 2. Configure Supabase
1. **Storage**: Create a bucket named `resources` and keep it **Private** (*Public bucket* turned **off**).
2. **Authentication → Providers → Email**: For local development, turn **off** *Confirm email* so new accounts sign in immediately (otherwise the Register screen prompts users to confirm via inbox).
3. **Keys & Database URL**:
   - From **Project Settings → API**, copy your **Project URL**, **`anon` public key**, and **`service_role` secret key**.
   - From **Connect**, copy your **PostgreSQL connection string** (use the *Session pooler* string on IPv4-only networks).

### 3. Configure Environment Variables

```bash
# From the prepall/ directory:
cp server/.env.example server/.env
cp client/.env.example client/.env
```

**`server/.env`**
```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@db.YOUR_REF.supabase.co:5432/postgres"
SUPABASE_URL=https://YOUR_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
SUPABASE_BUCKET=resources

GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001

PORT=5000
CLIENT_ORIGIN=http://localhost:5173
AI_DAILY_LIMIT_PER_USER=200
AI_DAILY_LIMIT_GLOBAL=1000
TRUST_PROXY=
```

**`client/.env`**
```env
VITE_API_URL=http://localhost:5000/api
VITE_SUPABASE_URL=https://YOUR_REF.supabase.co
VITE_SUPABASE_ANON_KEY=your_anon_public_key
```

### 4. Install Dependencies, Migrate & Start

```bash
# 1. Install server & client dependencies
npm run install:all

# 2. Generate Prisma client & apply migrations (enables pgvector + creates schema)
cd server
npx prisma generate
npx prisma migrate deploy
cd ..

# 3. Terminal 1 — Start Express API (http://localhost:5000)
npm run dev:server

# 4. Terminal 2 — Start Vite React App (http://localhost:5173)
npm run dev:client
```

---

## Testing

```bash
# Frontend unit, routing & page integration tests + production bundle check
cd client
npm test
npm run build

# Backend fast unit + client<->server route contract tests (no local Postgres required)
cd ../server
SKIP_DB_SETUP=1 npx vitest run extractText.test.js fileValidation.test.js ai.test.js chunking.test.js scheduler.test.js helpers.test.js

# Full backend integration, security & migration suites (requires disposable Postgres + pgvector ending in _test)
docker run -d --name prepall-test-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=prepall_test -p 5433:5432 pgvector/pgvector:pg16
npx prisma generate
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/prepall_test npm test
```

---

## Live Production Deployment

PrepAll ships with ready-to-deploy configs for **Render** (`render.yaml`), **Vercel** (`client/vercel.json`), and **Netlify / Cloudflare Pages** (`client/public/_redirects`).

### 1. Deploy the Backend API (`Render` or `Railway`)
1. Push `prepall/` to GitHub and create a new **Web Service** (or Render **Blueprint** using `render.yaml`) with **Root Directory** set to `server`.
2. **Build Command**:
   ```bash
   npm install --include=dev && npx prisma generate && npx prisma migrate deploy
   ```
3. **Start Command**: `npm start` · **Health Check Path**: `/api/health`
4. Set environment variables:
   - `TRUST_PROXY=1`
   - `CLIENT_ORIGIN=https://<your-frontend-domain>`
   - `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET=resources`
   - `GEMINI_API_KEY`, `AI_DAILY_LIMIT_PER_USER=200`, `AI_DAILY_LIMIT_GLOBAL=1000`

### 2. Deploy the Frontend (`Vercel` or `Netlify`)
1. Import the repo with **Root Directory** set to `client` (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
2. `client/vercel.json` and `client/public/_redirects` automatically rewrite SPA deep links (`/library`, `/coding`, `/capture`, `/share/:token`) to `/index.html`.
3. Set environment variables:
   - `VITE_API_URL=https://<your-backend-domain>/api`
   - `VITE_SUPABASE_URL=https://YOUR_REF.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=your_anon_public_key`

### 3. Configure Supabase Auth URLs
- In **Supabase → Authentication → URL Configuration**, set **Site URL** to `https://<your-frontend-domain>` and add `https://<your-frontend-domain>/**` under **Redirect URLs** so email confirmation links land directly in your live app.

---

## API Reference

All endpoints except `GET /api/health` and `GET /api/public/shares/:token` require `Authorization: Bearer <supabase_access_token>`.

| Method & Path | Description |
|---|---|
| `GET /api/health` · `GET /api/me` | Health check · Verified current user |
| `GET / POST /api/subjects` · `PATCH / DELETE /api/subjects/:id` | Subject Spaces CRUD (+ cascade delete all nested files) |
| `GET / POST /api/subjects/:subjectId/categories` · `PATCH / DELETE .../:id` | Category Folders CRUD (+ cascade delete stored files) |
| `GET / POST / DELETE /api/categories/:categoryId/share` | Inspect, create, or revoke a public read-only folder share link |
| `GET /api/public/shares/:token` · `POST /api/public/shares/:token/clone` | Public shared folder view (no login required) · 1-click clone into signed-in account |
| `POST /api/inbox/capture` | Global Quick Capture (`Ctrl+K` / Web Clipper) into auto-managed `Quick Inbox → Unsorted` |
| `GET /api/resources` | Cross-workspace All Resources library feed (includes pins, status modes & signed file URLs) |
| `POST /api/resources/:id/pin` · `POST /api/resources/:id/status` · `POST /api/resources/:id/move` | Toggle `★` pin · Set mode (`study \| to_read \| reference \| archived`) · Move card across folders |
| `GET / POST /api/categories/:categoryId/resources` | List · Create resource (JSON or `multipart/form-data` with `file` or `url` + auto AI enrichment) |
| `POST /api/categories/:categoryId/resources/batch-links` | Tab-Dump batch import of up to 15 public URLs with SSRF-safe extraction & auto-tagging |
| `PATCH / DELETE /api/categories/:categoryId/resources/:id` | Update metadata/notes · Delete resource (+ stored file) |
| `GET /api/categories/:categoryId/resources/:id/file-url` | Issue fresh 1-hour signed download URL after ownership check |
| `POST /api/categories/:categoryId/resources/:id/summarize` | Extract text / run Vision OCR, (re)generate AI summary & rebuild vector index |
| `POST /api/categories/:categoryId/resources/:id/flashcards` | Distill resource into `2–8` atomic Q&A flashcard resources in the same category |
| `POST /api/categories/:categoryId/resources/:id/rate` | Record SM-2 recall rating (`again \| hard \| good \| easy`) |
| `GET /api/revision` | Study-mode resources currently due or marked for spaced-repetition review |
| `GET /api/search?q=` · `GET /api/search/semantic?q=` | Case-insensitive keyword search · `pgvector` semantic meaning search |
| `GET /api/ai/usage` · `POST /api/ai/chat` | Daily AI quota meter · Grounded RAG Q&A with citations & follow-ups |
| `POST /api/ai/quiz` · `POST /api/ai/quiz/evaluate` | Generate grounded mock-interview questions · Grade candidate answers |
| `GET / POST /api/coding/problems` · `PATCH / DELETE .../:id` · `POST .../:id/review` | LeetCode & DSA tracker with 3-day spaced review cycle |
| `GET / POST /api/coding/projects` · `PATCH / DELETE .../:id` | Project Ideas Space blueprints, stages, tech stacks & attached resources |
| `GET / POST /api/tasks` · `PATCH .../:id` · `PATCH .../:id/toggle` · `DELETE .../:id` | Daily date-scoped tasks CRUD & completion toggle |
| `GET / POST /api/tasks/weekly-goals` · `PATCH .../:id/toggle` · `DELETE .../:id` | ISO-Monday Weekly Goals focus board |
| `GET / POST /api/reminders` · `PATCH / DELETE /api/reminders/:id` | Timed popup reminders (`pending`, `snooze`, `done`) |

### Standard Error Shape
Every error returns `{ "error": "Human-readable message", "code": "MACHINE_CODE" }`:

| HTTP Status | `code` | Meaning |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Invalid or missing input |
| `401` | `UNAUTHENTICATED` | Missing, malformed, or expired Supabase JWT |
| `404` | `NOT_FOUND` | Resource/route does not exist **or belongs to another user** |
| `409` | `CONFLICT` | Duplicate subject or category name |
| `413` | `FILE_TOO_LARGE` | File exceeds 50 MB |
| `415` | `UNSUPPORTED_FILE_TYPE` | Disallowed extension or file bytes do not match extension |
| `422` | `UNPROCESSABLE` | Insufficient extractable text or visual content for AI generation |
| `429` | `RATE_LIMITED` · `AI_QUOTA_EXCEEDED` | Per-IP / per-user burst limit · Daily Gemini budget reached |
| `502` / `503` | `UPSTREAM_ERROR` · `AI_UNAVAILABLE` | Storage signing/read failure · Upstream Gemini outage |

---

## Project Structure

```text
prepall/
├── render.yaml                 # Render Blueprint for Express + Prisma production deployment
├── client/                     # React 19 + Vite frontend
│   ├── vercel.json             # Vercel SPA deep-link rewrite & security headers
│   ├── public/_redirects       # Netlify / Cloudflare Pages SPA deep-link rewrite
│   ├── src/
│   │   ├── api/axios.js        # Axios client with Supabase Bearer token interceptor
│   │   ├── components/         # Shell, QuickCaptureModal, ScratchpadDrawer, FocusTimer, ReminderPopup, MarkdownContent, BookmarkletBar, ResourceBody
│   │   ├── context/            # AuthContext (Supabase session lifecycle)
│   │   ├── lib/                # Theme palette, formatters, exportPack, bookmarklet, quotes, revisionStore, reminderStore
│   │   ├── pages/              # Dashboard, LibraryPage, SubjectPage, CategoryPage, RevisionPage, CodingPage, InterviewPrepPage, TasksPage, CapturePage, SharedFolderPage, Login, Register
│   │   └── index.css           # Editorial Study-Desk & Field-Notebook design system
│   └── tests/                  # Vitest + React Testing Library suites (80 tests)
├── server/                     # Express 5 + Prisma 6 API
│   ├── prisma/                 # schema.prisma + numbered SQL migrations (pgvector, CHECK constraints, Coding, Library, WeeklyGoals, Shares, Reminders)
│   ├── src/
│   │   ├── controllers/        # subject, category, resource, library, share, coding, task, reminder, and ai controllers
│   │   ├── lib/                # fileValidation, extractText, webExtract (SSRF-safe), ai (Gemini + failover), scheduler (SM-2), chunking, storage
│   │   ├── middleware/         # JWT auth, per-IP & per-user rate limiters, Multer upload, error handler
│   │   ├── routes/             # Express routers
│   │   └── services/           # aiService (atomic quota reservation) & indexService (versioned pgvector indexing & RAG retrieval)
│   └── tests/                  # Unit, API integration, security, migration & contract suites (147 unit/contract tests + DB suites)
└── ARCHITECTURE.md             # Deep-dive design decisions & trade-offs
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for deeper notes on tenancy, concurrency, storage ordering, and trade-offs.
