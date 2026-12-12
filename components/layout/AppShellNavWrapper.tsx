'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/components/providers/AuthProvider'
import { AppShellNav } from '@/components/layout/AppShellNav'

const PUBLIC_ROUTES = ['/login', '/signup', '/auth/callback', '/auth/confirm']

export function AppShellNavWrapper() {
  const pathname = usePathname()
  const router = useRouter()
  const { user, loading, signOut } = useAuth()

  const isPublicRoute = PUBLIC_ROUTES.some(route => pathname.startsWith(route))
  const isPortalRoute = pathname.startsWith('/portal/quote/')

  // Don't show nav on auth routes or isolated client e-sign portals
  if (isPublicRoute || isPortalRoute) {
    return null
  }

  const handleSignOut = async () => {
    await signOut()
    router.push('/login')
    router.refresh()
  }

  return (
    <AppShellNav
      authUserEmail={user?.email ?? null}
      authLoading={loading}
      onSignOut={handleSignOut}
    />
  )
}