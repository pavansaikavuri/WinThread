import { createServerClient as createSupabaseServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

export function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

export function hasServiceRoleEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  )
}

export async function createServerClient() {
  const cookieStore = await cookies()
  return createSupabaseServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Safe no-op when invoked from a read-only Server Component context
          }
        },
      },
    }
  )
}

export async function createServiceRoleClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  )
}

/**
 * Resolve the current workspace ID from the authenticated user's JWT claims,
 * app_metadata, or workspace ownership lookup.
 */
export async function resolveCurrentWorkspaceId(): Promise<string | null> {
  if (!hasSupabaseEnv()) return null

  const supabase = await createServerClient()
  const { data } = await supabase.auth.getClaims()

  const directClaim = data?.claims?.workspace_id
  if (typeof directClaim === 'string' && directClaim.length > 0) {
    return directClaim
  }

  const appMeta = data?.claims?.app_metadata as Record<string, unknown> | undefined
  if (typeof appMeta?.workspace_id === 'string' && appMeta.workspace_id.length > 0) {
    return appMeta.workspace_id
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const metaWorkspaceId = user.app_metadata?.workspace_id
  if (typeof metaWorkspaceId === 'string' && metaWorkspaceId.length > 0) {
    return metaWorkspaceId
  }

  const lookupClient = hasServiceRoleEnv() ? await createServiceRoleClient() : supabase
  const { data: owned } = await lookupClient
    .from('workspaces')
    .select('id')
    .eq('owner_id', user.id)
    .limit(1)
    .maybeSingle()

  return (owned?.id as string | undefined) ?? null
}

/**
 * Get the current authenticated user (server-side).
 * Returns null if not authenticated.
 */
export async function getCurrentUser() {
  if (!hasSupabaseEnv()) return null

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  return user
}

/**
 * Get the current session (server-side).
 * Returns null if no session.
 */
export async function getCurrentSession() {
  if (!hasSupabaseEnv()) return null

  const supabase = await createServerClient()
  const { data: { session } } = await supabase.auth.getSession()

  return session
}

/**
 * Create a server-side Supabase client with the user's workspace_id
 * injected into the JWT for RLS policy evaluation.
 * Use this in Server Actions that need to operate on the user's workspace.
 */
export async function createWorkspaceClient(): Promise<SupabaseClient | null> {
  const workspaceId = await resolveCurrentWorkspaceId()
  if (!workspaceId) return null

  const cookieStore = await cookies()
  return createSupabaseServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Safe no-op in read-only contexts
          }
        },
      },
      global: {
        headers: {
          'x-workspace-id': workspaceId,
        },
      },
    }
  )
}