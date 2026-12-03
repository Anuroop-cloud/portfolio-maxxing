# Portfolio + Resume Studio

A personal portfolio with a private admin for editing everything on the page, a resume
editor that exports **PDF, `.tex` and Open-in-Overleaf**, and an **AI tailor** that adapts the
resume to a job description using your own Claude or OpenAI key. Seven switchable themes.

**Stack:** Vite + React 19 + TypeScript · FastAPI · MongoDB · Vercel (same layout as Velvet Fox).

```
src/                 React app
  App.tsx            public site (themes, sections)
  admin/             /admin — lazy-loaded, never downloaded by visitors
  resume/            HTML resume renderer + public /resume page
  styles/            tokens.css (default theme) · site.css (layout) · themes.css (6 more themes)
backend/             FastAPI: auth, content, resume, LaTeX, AI
  tests/             pytest suite (in-memory Mongo, mocked AI — no network)
shared/              default content + master resume JSON (used by both sides)
api/index.py         Vercel serverless entry
```

## Run locally

```sh
# 1. Python API
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt
cp .env.example .env
python -m backend.setup            # prints ADMIN_PASSWORD_HASH + APP_SECRET → paste into .env
# either set MONGODB_URI, or for a throwaway local DB add:  MONGO_MOCK=1
python -m backend.main             # http://127.0.0.1:8000

# 2. Frontend (second terminal)
npm install
npm run dev                        # http://127.0.0.1:5173  (admin: /admin, resume: /resume)
```

Tests: `python -m pytest backend/tests -q` · Type-check + build: `npm run build`

## Deploy (Vercel)

1. Create a MongoDB Atlas cluster; allow Vercel's IPs (or 0.0.0.0/0 with a strong password).
2. Import the repo in Vercel. Set env vars: `MONGODB_URI`, `MONGO_DB_NAME`, `ADMIN_PASSWORD_HASH`, `APP_SECRET`.
3. Deploy. `vercel.json` adds CSP/HSTS headers, routes `/api/*` to FastAPI, and keeps `/admin` out of search engines.

## How the pieces work

**Admin auth.** One password, stored only as a scrypt hash in an env var. Login sets a random
session token in an `HttpOnly; SameSite=Strict; Secure` cookie (only its SHA-256 is stored in
Mongo, with a TTL). 5 failed logins per IP → 15-minute lockout, tracked in Mongo so it holds
across serverless instances. Writes also require a same-origin `Origin` header. The `/admin` URL
is not a secret and doesn't need to be.

**Content.** Everything on the page lives in one JSON document validated by Pydantic
(`extra="forbid"`). The admin form is generated from the JSON's shape, so adding a field to the
schema + defaults makes it editable with no UI work. Images upload to Mongo (≤4 MB, PNG/JPEG/WebP
verified by magic bytes — no SVG). Videos: YouTube/Vimeo/Loom embed URLs or a hosted `.mp4`.

**Resume.** The master resume is JSON. Two renderers read it:
- `backend/resume_tex.py` → LaTeX in the Jake's-Resume layout (escapes `& % $ # _ { } ~ ^ \`, maps → ≠ — etc.).
  Verified to compile with pdflatex to one Letter page matching the original PDF.
- `src/resume/ResumeDocument.tsx` → HTML twin (Computer Modern, same margins/indents/spacing),
  printed via the browser's *Save as PDF* — selectable text, ATS-readable, no server needed.
`**bold**` in bullets becomes `\textbf{}` / `<strong>` in both.

**AI tailor.** Your key is encrypted (Fernet, `APP_SECRET`) and only used server-side; the browser
only ever sees the last 4 characters. The model edits JSON, never LaTeX, and its output is
validated against the schema (one retry on invalid JSON). Then:
- **pinned facts:** header, education, company/role/dates/location and project names/links are copied back from the master;
- **honesty guard:** experiences, projects or skills not in the master are **errors** (can't be saved — also enforced by the API);
  numbers that don't appear anywhere in the master are **warnings**;
- you review a diff, refine in a chat loop ("shorter", "drop X"), and save it as a named version per application.

**Themes.** `jidou` (default) plus six styles studied from popular sites — tokens and layout
patterns only, no code copied: Spotlight (brittanychiang.com), Midnight (linear.app), Notes
(leerob.com), Neo-brutal (gumroad.com), Bento (bento.me / linktr.ee), Raw (brutalistwebsites.com).
Palettes avoid purple/indigo gradients, slate+cyan and neon glows. Preview any theme with `/?theme=<id>`;
optionally let visitors switch from the footer.

## Product roadmap (not built yet)

Every document already carries `owner_id`. Turning this into a product needs: sign-up + per-user
auth (replace the env-var password), tenant routing (subdomain or `/u/<name>`), per-user media
storage (S3/R2 instead of Mongo), usage limits on AI calls, and billing. Scope that separately.
