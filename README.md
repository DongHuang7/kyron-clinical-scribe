# AI Clinical Scribe

A provider-facing clinical documentation platform: a provider pastes a raw encounter
transcript (or types freeform observations), and the system streams back a structured
SOAP note with suggested ICD-10 codes in real time. Built for the Kyron Medical
technical challenge.

**Live demo:** https://52.6.52.151.nip.io

| Role     | Email                  | Password    |
|----------|------------------------|-------------|
| Admin    | admin@clinic.com       | `Admin1!`   |
| Provider | dr.chen@clinic.com     | `Provider1!`|
| Provider | dr.patel@clinic.com    | `Provider2!`|
| Provider | dr.okonkwo@clinic.com  | `Provider3!`|

---

## Stack

- **Backend:** FastAPI (async), SQLAlchemy 2.0 (async), PostgreSQL, `anthropic` SDK
- **Frontend:** React + TypeScript, Vite, Tailwind, Zustand
- **Infra:** AWS EC2 (Ubuntu), AWS RDS (Postgres, private subnet), nginx reverse proxy,
  Let's Encrypt, AWS Secrets Manager

## Architecture at a glance

```
Browser ──HTTPS──▶ nginx (EC2, :443) ──┬──▶ /              → static React build
                                        └──▶ /api/*         → uvicorn (127.0.0.1:8000)
                                                                   │
                                                                   ▼
                                                          FastAPI (async, pooled)
                                                                   │
                                              ┌────────────────────┼───────────────────┐
                                              ▼                    ▼                   ▼
                                     RDS Postgres (VPC-only)   Claude (Anthropic)   AWS Secrets Manager
```

The app process is never exposed directly — nginx terminates TLS on 443/80 and proxies
to uvicorn on loopback only. RDS sits in a private subnet with a security group that
only accepts inbound 5432 from the EC2 instance's security group, not `0.0.0.0/0`.

---

## Implementation approach, by requirement

### Auth & multi-role access
JWT access tokens (15–30 min) plus a separate, hashed, rotating refresh token, both
delivered as `httpOnly` cookies (never `localStorage`, so a client-side XSS can't
exfiltrate the session). `refresh_token` is scoped to `path=/auth/refresh` and stored
in the DB as a SHA-256 hash — the raw value never touches the database. Every refresh
revokes the old token and issues a new one (rotation), and `is_active` is re-checked
on every refresh, so deactivating a provider immediately kills their ability to renew
a session. Three provider accounts and one admin account are seeded via
`backend/app/seed.py`. Role is enforced server-side via FastAPI dependencies
(`require_provider`, `require_admin`) — the frontend hides UI, but the backend is the
actual boundary; every encounter route also checks row-level ownership
(`encounter.provider_id == current_user.id`) before returning data.

### Streaming SOAP generation
`POST /api/encounters/{id}/generate` returns a `StreamingResponse` (`text/event-stream`)
that proxies Claude's token stream directly — each token is forwarded as an SSE `chunk`
event as it arrives, not buffered until the full response is ready. The frontend reads
the `fetch` response body with a `ReadableStream` reader and re-parses the accumulating
JSON on every chunk to render the SOAP sections progressively. nginx has
`proxy_buffering off` specifically on the `/api/encounters/*/generate` location, since
buffering there would silently turn "streaming" back into "wait for the whole
response."

### Patient history & context injection
Patients are matched by `(first_name, last_name, date_of_birth)` — a DB unique
constraint, not a frontend lookup. When a provider starts an encounter, the backend
(`_get_prior_history` in `encounters.py`) queries the patient's prior *saved* note
versions directly from Postgres and folds them into the system prompt server-side,
before ever calling the model. The frontend never sees or sends prior notes — it only
sends the current transcript. This was a deliberate choice to satisfy "retrieval via a
backend function, not frontend prompt-stuffing": the model is told explicitly whether
it's dealing with a new or returning patient, and is instructed to reference relevant
prior diagnoses/treatments only when there's real history to reference.

### Note versioning & audit trail
`note_versions` is append-only: every save inserts a new row with an incrementing
`version_number` scoped to the encounter (`UNIQUE(encounter_id, version_number)`);
nothing is ever updated or deleted. `saved_by` and `created_at` are recorded per
version, so "who changed what, when" is answerable directly from the table. A
separate `audit_logs` table records higher-level actions (login, note saves,
provider/template changes) for the admin dashboard, and is treated as immutable —
even the cleanup work done during development only ever removed test *encounters*,
never audit log rows referencing them.

### ICD-10 search
A two-stage search: a fast Postgres `ILIKE`-style text match against an embedded
~300-code dataset (`backend/app/data/icd10_codes.json`, loaded into `icd10_codes`)
for literal/keyword hits, merged with a semantic pass where Claude Haiku ranks the
same embedded dataset against the free-text query for conceptual matches ("can't
catch my breath" → J45.909 Asthma, unspecified). No calls to any external ICD-10
API. Results are deduplicated and score-sorted; clicking a result appends it directly
to the open note's Assessment section.

### Admin dashboard & live template updates
Templates are structured system-prompt fragments stored in `note_templates`, CRUD'd
by admins. The "no refresh required" requirement is handled by *not* caching the
prompt anywhere: the frontend only ever sends a template's UUID with each generate
request; `generate_note` re-queries `note_templates` by that ID, filtered on
`is_active`, fresh from Postgres on every single call. There is no version of the
prompt text cached client-side or server-side between edits and the next generation.
(Verified directly against the live deployment: an admin edit reached a provider's
very next "Generate Note" click with zero delay.) The provider's template dropdown
is additionally re-fetched immediately before each generate call, so a rename or
deactivation is reflected in the UI itself, not just in the underlying prompt.

### Session persistence
`encounters.draft_state` (JSONB) holds the in-progress transcript/SOAP note/ICD
codes/template selection. The frontend autosaves it via `PATCH /encounters/{id}/draft`
on a 5s debounce. Because this lives in Postgres keyed by encounter (not
`localStorage`), reopening the same encounter from a different browser or device
restores the same draft.

### Non-happy-path scenarios
1. **Non-clinical transcript.** The system prompt instructs the model to return
   `{"error": "non_clinical", ...}` instead of fabricating a SOAP note when the input
   has no real clinical content; the frontend surfaces this as an explicit banner
   instead of rendering a hallucinated note.
2. **Session expiry mid-action.** A 401 triggers an axios interceptor that attempts a
   silent token refresh; if that also fails (session truly dead), a global handler
   clears client auth state and every protected route redirects to `/login` — without
   losing draft data, since the draft was already persisted server-side by the 5s
   autosave, independent of this redirect.

---

## Database schema

See `infrastructure/schema.sql` for the authoritative, commented DDL (SQLAlchemy
models in `backend/app/models.py` are kept in sync with it). Summary:

```
users ──┬──1:N──▶ refresh_tokens
        ├──1:N──▶ encounters (provider_id)
        └──1:N──▶ note_versions (saved_by)

patients ──1:N──▶ encounters   (unique on first_name, last_name, date_of_birth)

note_templates ──1:N──▶ encounters   (optional; content re-read fresh at generate time)

encounters ──1:N──▶ note_versions    (append-only)

icd10_codes        — standalone, embedded dataset
audit_logs          — user_id nullable-FK, immutable action log
```

Indexes are chosen for the actual access patterns: `(provider_id, created_at)` for a
provider's encounter list, `encounter_id` on `note_versions` for version-history
lookups, and `created_at` on `audit_logs` for the admin log view.

## Infrastructure

- **Compute:** EC2 (Ubuntu), FastAPI run under `systemd` via `uvicorn`, bound to
  `127.0.0.1:8000` only.
- **Reverse proxy:** nginx terminates TLS (Let's Encrypt, auto-renewing via certbot),
  redirects 80→443, rate-limits `/api/auth/*` and `/api/*` separately, and disables
  buffering specifically on the SSE generate endpoint.
- **Database:** RDS Postgres, `--no-publicly-accessible`, security group only allows
  5432 from the EC2 instance's security group.
- **Connection pooling:** SQLAlchemy async engine with `pool_size=5, max_overflow=10,
  pool_pre_ping=True` — one pool per app process, not a connection per request.
- **Secrets:** `DATABASE_URL`, `SECRET_KEY`, and `ANTHROPIC_API_KEY` live in AWS
  Secrets Manager (`clinical-scribe/prod`), fetched at process startup via an IAM
  instance role — nothing is hardcoded, and no `.env` file is committed
  (`backend/.env.example` documents the shape without real values).

## AI model choices

- **Note generation (`claude-sonnet-4-6`):** the generation task is long-form clinical
  reasoning under a strict output schema (SOAP + ICD-10), where quality and
  instruction-following matter more than raw latency — a stronger model reduces the
  risk of malformed JSON or clinically thin notes.
- **ICD-10 semantic search (`claude-haiku-4-5-20251001`):** this is a short, frequent,
  low-latency ranking task (symptom phrase → top-N codes from an embedded list), where
  a fast/cheap model is the right trade-off and is called on every keystroke-driven
  search.

## Pioneer features

- **Automatic red-flag detection** (`detect_red_flags` in `ai_service.py`): the
  transcript is scanned for clinically urgent patterns (suicidal/homicidal ideation,
  chest pain + dyspnea, stroke symptoms, anaphylaxis, sepsis, overdose, abuse
  disclosure) *before* generation, and surfaced as a banner in the workspace.
- **Note version diff view** (`components/encounter/NoteDiff.tsx`): providers can see
  exactly what changed between two saved versions of a note, not just a flat list of
  timestamps.

---

## Local development

```bash
# Backend
cd backend
python3.12 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # fill in a local DATABASE_URL and ANTHROPIC_API_KEY
python -m app.seed     # creates demo accounts, templates, ICD-10 dataset
uvicorn app.main:app --reload

# Frontend
cd frontend
npm install
npm run dev             # proxies /api to localhost:8000, see vite.config.ts
```

## Deployment

`infrastructure/provision_aws.sh` provisions the VPC-scoped RDS instance, EC2
instance, security groups, Secrets Manager secret, and IAM role from scratch.
`infrastructure/deploy_app.sh` builds the frontend, packages the backend, and runs
the remote setup (nginx config, systemd service, certbot) on the EC2 host.
`infrastructure/deploy_info.txt` records the current live instance's non-secret
metadata (public IP, RDS endpoint hostname, domain, region, Secrets Manager secret
*name*) so redeploys don't need re-provisioning.
