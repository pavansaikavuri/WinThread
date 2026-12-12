'use client'

import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { createBrowserSupabaseClient } from '@/lib/supabase/browser'
import type { User, Session } from '@supabase/supabase-js'

interface AuthContextType {
  user: User | null
  session: Session | null
  loading: boolean
  workspaceId: string | null
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const hasPublicSupabaseEnv = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(hasPublicSupabaseEnv)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)

  useEffect(() => {
    if (!hasPublicSupabaseEnv) {
      return
    }
    const supabase = createBrowserSupabaseClient()

    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        setWorkspaceId((session.user.app_metadata?.workspace_id as string) || null)
      }
      setLoading(false)
    })

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        setWorkspaceId((session.user.app_metadata?.workspace_id as string) || null)
      } else {
        setWorkspaceId(null)
      }
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [hasPublicSupabaseEnv])

  const signOut = async () => {
    if (!hasPublicSupabaseEnv) return
    const supabase = createBrowserSupabaseClient()
    await supabase.auth.signOut()
    setUser(null)
    setSession(null)
    setWorkspaceId(null)
  }

  return (
    <AuthContext.Provider value={{ user, session, loading, workspaceId, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}