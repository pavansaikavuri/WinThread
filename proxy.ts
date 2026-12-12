import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.next()
  }

  const pendingCookies: Array<{ name: string; value: string; options: Record<string, unknown> }> = []
  const pendingHeaders: Record<string, string> = {}

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return parseCookieHeader(request.headers.get('Cookie') ?? '')
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            pendingCookies.push({ name, value, options })
          })
        },
      },
    }
  )

  // Trigger lazy session init / refresh before any route code runs.
  // This ensures the user's session is fresh for server components and actions.
  await supabase.auth.getClaims()

  const response = NextResponse.next()

  for (const { name, value, options } of pendingCookies) {
    response.headers.append('Set-Cookie', serializeCookieHeader(name, value, options))
  }
  for (const [key, value] of Object.entries(pendingHeaders)) {
    response.headers.set(key, value)
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - portal/quote (public client-facing e-sign portal)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|portal/quote).*)',
  ],
}