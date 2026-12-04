# Proofolio — your resume, with receipts

A multi-user platform: people import their resume, LinkedIn export and GitHub, edit everything in a
Notion-style workspace, publish a themed portfolio at `/u/<username>`, match and tailor their
resume to job descriptions **without inventing facts**, and send tracked resume links.

**Stack:** Vite + React 19 + TypeScript · FastAPI · MongoDB · Vercel.

```
src/
  landing/           /          marketing page
  auth/              /login /signup (email+password, Google)
  workspace/         /app/*     Notion-style workspace (sidebar, inline editing, autosave)
    pages/           Home, Inbox, About me, Projects (board/table), Experience, Import, Job match,
                     Tracked links, Publish & theme, Settings
  admin/             editor pieces reused by the workspace (resume editor, AI tailor, versions, raw "All fields")
  App.tsx            /u/:username public portfolio and /preview (your draft, as recruiters see it)
  resume/            HTML resume renderer; /u/:username/resume and /r/:token
backend/
  accounts.py        sign-up/login, Google OAuth, username, password, account deletion
  main.py            public + workspace API (every query scoped by owner_id)
  importers/         resume_pdf.py (rules, no AI) · linkedin.py (data export ZIP) · github.py
  match.py           job-description match (skills dictionary + weights, no AI)
  agent.py           resume-update suggestions (inbox)
  ai.py              tailoring + README→bullets with the user's own key; honesty guard
  tests/             47 tests, in-memory Mongo, AI and GitHub mocked
shared/              sample content (used for blank templates and `backend.seed`)
```

## Run locally

```sh
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt
cp .env.example .env
python -m backend.setup            # prints APP_SECRET + CRON_SECRET → paste into .env
# set MONGODB_URI, or for a throwaway in-memory DB add MONGO_MOCK=1
python -m backend.main             # API on :8000

npm install && npm run dev         # app on :5173 → sign up at /signup
```

Move your original single-owner content onto the platform (creates the account and publishes it):
`python -m backend.seed --email you@example.com --username anuroop-cloud`

Tests: `python -m pytest backend/tests -q` · Your own PDF: `RESUME_PDF=path.pdf python -m pytest backend/tests -k real`
· Type-check + build: `npm run build`

## Deploy (Vercel)

1. MongoDB Atlas cluster → `MONGODB_URI`.
2. Env vars: `MONGODB_URI`, `APP_SECRET`, `CRON_SECRET`, `PUBLIC_URL` (e.g. `https://proofolio.app`).
   Optional: `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `GITHUB_TOKEN`.
3. `vercel.json` routes `/api/*` to FastAPI, sets CSP/HSTS, keeps `/app`, `/preview`, `/r/*` out of
   search engines, and runs `/api/cron/sync` daily (re-syncs GitHub evidence + agent checks, 20 users/run).

## How it works (be able to explain each of these)

**Tenancy.** Every per-user document carries `owner_id`; every route takes it from the session,
never from the request. Lookups by an id the client sends always add `owner_id`, so another user's
id gives 404 (not 403 — no existence leak). `tests/test_isolation.py` proves it for versions, links,
inbox, media and AI keys.

**Auth.** Email+password (scrypt) or Google. Session = random token in an `HttpOnly; SameSite=Strict`
cookie; only its SHA-256 is stored, with a TTL. Login failures are limited per IP *and* per account.
Unknown email and wrong password return the same error, with equal timing. Google links to an
existing account by verified email; if that account was password-only and unverified, its password
and sessions are wiped (pre-account-hijacking defence). OAuth `state` is checked against a Lax cookie;
for GitHub "connect" the state is also stored server-side because the Strict session cookie isn't sent
on the redirect back from github.com.

**Imports never overwrite.** PDF and LinkedIn imports produce a resume; "merge" only adds entries that
aren't there and fills empty fields. GitHub imports refresh evidence on existing projects (matched by
repo URL or name) and never touch text you wrote.

**Resume PDF parser (no AI).** Words with positions/fonts → lines → sections by heading → per-section
rules; right-aligned dates/locations split by gaps; bold runs kept as `**bold**`; link annotations give
real URLs; `(cid:N)` glyphs treated as bullets. Returns a confidence score + warnings. Designed for
text-based single-column resumes; two-column layouts are detected and flagged. pdfplumber is MIT —
PyMuPDF/pymupdf4llm and OpenResume are AGPL, so they're not used in this hosted service.

**LinkedIn.** Uses the user's own data export ZIP (legal, free). Only known CSVs are read, in memory,
with size caps (zip-bomb safe, no path traversal).

**GitHub evidence.** Commits are counted with `?author=<login>`, so team repos show the user's own
work, and the proof link goes to exactly that list. README "Features" bullets become highlights.

**Job match.** ~200 skills with aliases and boundary rules (`C` ≠ `C++`, "Google"/"go fast" ≠ Go),
weighted ×1.5 under "requirements", ×0.5 under "nice to have". Output: on resume / provable but
missing / not in evidence, plus an honest "potential" score.

**Honesty guard (AI).** The model edits JSON; dates, titles, links are pinned back from the master;
new employers/projects/skills block saving (server-side too); numbers not in the master are flagged.
README→bullets drops any bullet containing a number the README doesn't contain.

**Agent inbox.** Deterministic rules (better project than your weakest resume project, skill used in
≥2 projects but not listed, stack drift from GitHub languages) create suggestions with a stable key,
so dismissed ones never come back. Suggestions auto-resolve when you act on your own. Accepting
edits the master resume; nothing changes without a click.
*Next (the AI-engineering work):* log accept/dismiss, build an eval set, tune `project_score`
weights against acceptance rate, add an LLM judge for "is bullet B stronger than A?".

**Tracked links.** `/r/<random token>`; opens are counted unless the viewer is the owner or a bot
(link-preview crawlers, headless browsers). Stored: time, mobile/desktop, referring host. No IPs.
Views auto-delete after 180 days. Your private label is never sent to the viewer.

## Not built yet (product roadmap)

- Email verification and password reset (needs an email provider, e.g. Resend/SES).
- Billing (Razorpay/Stripe) and plan limits; "Made with Proofolio" badge removal as a Pro perk.
- Custom domains; S3/R2 for media (images are in Mongo today, 40 per user).
- LLM fallback for low-confidence PDF parses; certifications/achievements sections.
- Recruiter-side search, placement-cell (B2B) cohort dashboards, interview prep from your repos.
