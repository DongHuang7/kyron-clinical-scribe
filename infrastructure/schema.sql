-- Clinical Scribe ERD — PostgreSQL
-- This is the authoritative schema reference. SQLAlchemy auto-creates from models.py.

-- Roles enum
CREATE TYPE user_role AS ENUM ('provider', 'admin');
CREATE TYPE encounter_status AS ENUM ('draft', 'generating', 'generated', 'saved');

-- Users (providers + admins)
CREATE TABLE users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email       VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role        user_role NOT NULL,
    full_name   VARCHAR(255) NOT NULL,
    specialty   VARCHAR(255),
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_users_email ON users (email);

-- Refresh tokens (stored hashed; rotated on each use)
CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id),
    token_hash  VARCHAR(255) UNIQUE NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_refresh_tokens_hash ON refresh_tokens (token_hash);

-- Patients (deduped by (first_name, last_name, dob))
CREATE TABLE patients (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name    VARCHAR(100) NOT NULL,
    last_name     VARCHAR(100) NOT NULL,
    date_of_birth DATE NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_patient_identity UNIQUE (first_name, last_name, date_of_birth)
);

-- Note templates (structured AI prompts per encounter type)
CREATE TABLE note_templates (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(255) NOT NULL,
    encounter_type VARCHAR(100) NOT NULL,
    system_prompt  TEXT NOT NULL,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_by     UUID NOT NULL REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Encounters (one per provider+patient visit)
CREATE TABLE encounters (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES users(id),
    patient_id  UUID NOT NULL REFERENCES patients(id),
    template_id UUID REFERENCES note_templates(id),
    transcript  TEXT,
    status      encounter_status NOT NULL DEFAULT 'draft',
    -- JSONB blob for session persistence across devices
    draft_state JSONB,
    -- Red flags detected in transcript before generation
    red_flags   JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_encounters_provider_id ON encounters (provider_id);
CREATE INDEX ix_encounters_patient_id  ON encounters (patient_id);
CREATE INDEX ix_encounters_provider_created ON encounters (provider_id, created_at);

-- Note versions (append-only; prior versions never deleted)
-- Each save creates a new row; version_number is monotonically increasing per encounter
CREATE TABLE note_versions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    encounter_id   UUID NOT NULL REFERENCES encounters(id),
    version_number INTEGER NOT NULL,
    -- {subjective, objective, assessment, plan}
    soap_note      JSONB NOT NULL,
    -- [{code, description}]
    icd_codes      JSONB NOT NULL DEFAULT '[]',
    saved_by       UUID NOT NULL REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_note_version UNIQUE (encounter_id, version_number)
);
CREATE INDEX ix_note_versions_encounter ON note_versions (encounter_id);

-- ICD-10 codes (embedded dataset, 300+ entries)
CREATE TABLE icd10_codes (
    id          SERIAL PRIMARY KEY,
    code        VARCHAR(10) UNIQUE NOT NULL,
    description TEXT NOT NULL,
    category    VARCHAR(100) NOT NULL
);
CREATE INDEX ix_icd10_code ON icd10_codes (code);
CREATE INDEX ix_icd10_description ON icd10_codes (description);

-- Audit log (immutable record of all significant actions)
CREATE TABLE audit_logs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID REFERENCES users(id),
    action        VARCHAR(100) NOT NULL,
    resource_type VARCHAR(50) NOT NULL,
    resource_id   VARCHAR(36),
    details       JSONB,
    ip_address    VARCHAR(45),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_audit_logs_created ON audit_logs (created_at);
CREATE INDEX ix_audit_logs_user    ON audit_logs (user_id);

-- ── Notes ─────────────────────────────────────────────────────────────────────
-- users 1→N refresh_tokens       (one user, many sessions; rotated on use)
-- users 1→N encounters           (provider owns their encounters)
-- users 1→N note_versions        (saved_by — who saved each version)
-- patients 1→N encounters        (same patient, multiple visits)
-- note_templates 1→N encounters  (optional; fetched fresh at generate time)
-- encounters 1→N note_versions   (append-only audit trail)
-- ── Indexing rationale ────────────────────────────────────────────────────────
-- ix_encounters_provider_created: primary query pattern (provider's encounter list, date-sorted)
-- ix_note_versions_encounter: version history lookup by encounter
-- ix_icd10_description: text search fallback
-- ix_audit_logs_created: admin audit log ordered by recency
