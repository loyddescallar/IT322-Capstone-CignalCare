-- FD-02: apply explicitly using the production database's approved migration workflow.
-- Confirm and secure backup first. Never execute from regular HTTP startup.
BEGIN;
CREATE TABLE IF NOT EXISTS public.admin_trusted_devices (
  id VARCHAR(36) PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  session_version INTEGER NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_trusted_user_expiry
  ON public.admin_trusted_devices (user_id, expires_at_ms);
ALTER TABLE public.admin_trusted_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_trusted_devices FROM PUBLIC;
-- Supabase API roles must not read trusted-device tokens.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.admin_trusted_devices FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.admin_trusted_devices FROM authenticated';
  END IF;
END $$;
COMMIT;
