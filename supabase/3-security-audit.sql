-- =============================================
-- ALIFBABA SECURITY EXTENSION MIGRATION
-- (Audit Trail + Encryption Metadata + OIDC Mapping)
-- =============================================
-- Jalankan di Supabase SQL Editor (opsional untuk produksi/DB sinkron;
-- aplikasi demo lokal juga menyimpan audit log secara lokal di data/audit-logs.jsonl)

-- 1. Tambah kolom opsional pada profiles untuk OIDC & Enkripsi PII
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS auth_provider TEXT DEFAULT 'local',
ADD COLUMN IF NOT EXISTS oidc_sub TEXT,
ADD COLUMN IF NOT EXISTS encrypted_email TEXT;

CREATE INDEX IF NOT EXISTS idx_profiles_oidc_sub ON public.profiles (oidc_sub);

-- 2. Tabel AUDIT_LOGS (Append-Only Tamper-Evident Audit Trail)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id TEXT NOT NULL,
    actor_username TEXT NOT NULL,
    actor_role TEXT NOT NULL CHECK (
        actor_role IN ('guest', 'student', 'teacher', 'superadmin')
    ),
    auth_method TEXT NOT NULL DEFAULT 'password',
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    decision TEXT NOT NULL CHECK (decision IN ('ALLOW', 'DENY')),
    policy_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILURE', 'BLOCKED')),
    ip_address TEXT,
    user_agent TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    encrypted_context TEXT,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_decision ON public.audit_logs (decision);

SELECT 'Security audit & OIDC schema migration completed!' AS status;
