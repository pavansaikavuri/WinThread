'use client'

import { useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createBrowserSupabaseClient } from '@/lib/supabase/browser'
import { Loader2, ArrowRight } from 'lucide-react'

function AuthCallbackPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get('redirect') || '/'
  const code = searchParams.get('code')
  const error = searchParams.get('error')
  const errorDescription = searchParams.get('error_description')
  const next = searchParams.get('next')

  useEffect(() => {
    async function handleCallback() {
      if (error) {
        console.error('Auth callback error:', error, errorDescription)
        router.push(`/login?error=${encodeURIComponent(errorDescription || error)}`)
        return
      }

      if (code) {
        const supabase = createBrowserSupabaseClient()
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)

        if (exchangeError) {
          console.error('Code exchange error:', exchangeError)
          router.push(`/login?error=${encodeURIComponent(exchangeError.message)}`)
          return
        }
      }

      // Successful auth - redirect to intended destination
      const destination = next || redirectTo
      router.push(destination)
      router.refresh()
    }

    handleCallback()
  }, [code, error, errorDescription, next, redirectTo, router])

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center py-12 px-4">
      <div className="text-center">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-emerald-950/50 border border-emerald-800 flex items-center justify-center animate-pulse">
          <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">Completing sign in…</h1>
        <p className="text-neutral-400">Please wait while we verify your session</p>
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-neutral-500">
          <ArrowRight className="w-4 h-4 animate-bounce" />
          <span>Redirecting to dashboard</span>
        </div>
      </div>
    </div>
  )
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-950 flex items-center justify-center"><Loader2 className="w-8 h-8 text-emerald-400 animate-spin" /></div>}>
      <AuthCallbackPageContent />
    </Suspense>
  )
}