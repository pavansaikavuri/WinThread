-- Migration: 20261213_auth_workspace_claims.sql
-- Description: Align RLS tenant isolation with Supabase app_metadata.workspace_id claims,
-- owner_id fallback during first-run setup, and optional Custom Access Token Hook.

CREATE OR REPLACE FUNCTION public.current_workspace_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (NULLIF(auth.jwt() ->> 'workspace_id', ''))::uuid,
    (NULLIF(auth.jwt() -> 'app_metadata' ->> 'workspace_id', ''))::uuid
  );
$$;

-- Optional Supabase Custom Access Token Hook for automatic top-level workspace_id claims
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claims JSONB;
  v_workspace_id UUID;
BEGIN
  claims := COALESCE(event->'claims', '{}'::jsonb);

  SELECT id INTO v_workspace_id
  FROM public.workspaces
  WHERE owner_id = (event->>'user_id')::uuid
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_workspace_id IS NOT NULL THEN
    claims := jsonb_set(claims, '{workspace_id}', to_jsonb(v_workspace_id::text), true);
  END IF;

  RETURN jsonb_set(event, '{claims}', claims, true);
END;
$$;

GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(JSONB) TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook(JSONB) FROM authenticated, anon, public;

-- Update workspaces RLS: allow access via signed workspace_id claim OR direct owner_id match
ALTER TABLE IF EXISTS workspaces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON workspaces;
CREATE POLICY workspace_isolation ON workspaces
  FOR ALL
  TO authenticated
  USING (id = public.current_workspace_id() OR owner_id = auth.uid())
  WITH CHECK (id = public.current_workspace_id() OR owner_id = auth.uid());

-- Update tenant table RLS policies to accept workspace_id claim OR workspace owner fallback
DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'icp_profiles',
    'threads',
    'outcomes',
    'quotes',
    'invoices',
    'invoice_sequences',
    'verified_reviews',
    'keyword_weights',
    'weights',
    'communication_consent',
    'suppressions',
    'events',
    'event_log',
    'job_failures',
    'llm_usage',
    'weight_change_log',
    'outreach_log'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
      EXECUTE format('DROP POLICY IF EXISTS workspace_isolation ON %I;', t);
      EXECUTE format('
        CREATE POLICY workspace_isolation ON %I
          FOR ALL
          TO authenticated
          USING (
            workspace_id = public.current_workspace_id()
            OR EXISTS (
              SELECT 1 FROM public.workspaces w
              WHERE w.id = workspace_id AND w.owner_id = auth.uid()
            )
          )
          WITH CHECK (
            workspace_id = public.current_workspace_id()
            OR EXISTS (
              SELECT 1 FROM public.workspaces w
              WHERE w.id = workspace_id AND w.owner_id = auth.uid()
            )
          );
      ', t);
    END IF;
  END LOOP;
END $$;

-- Read-only tenant policy for webhook_receipts (writes stay service_role only)
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'webhook_receipts') THEN
    ALTER TABLE webhook_receipts ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS webhook_receipts_read_only ON webhook_receipts;
    CREATE POLICY webhook_receipts_read_only ON webhook_receipts
      FOR SELECT
      TO authenticated
      USING (
        workspace_id = public.current_workspace_id()
        OR EXISTS (
          SELECT 1 FROM public.workspaces w
          WHERE w.id = workspace_id AND w.owner_id = auth.uid()
        )
      );
  END IF;
END $$;
