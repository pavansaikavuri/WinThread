'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createBrowserSupabaseClient } from '@/lib/supabase/browser'
import { Loader2, CheckCircle, AlertCircle, Mail, ArrowRight } from 'lucide-react'
import Link from 'next/link'

function AuthConfirmPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get('redirect') || '/setup'
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [message, setMessage] = useState('')

  useEffect(() => {
    async function checkSession() {
      const supabase = createBrowserSupabaseClient()
      const { data: { session }, error } = await supabase.auth.getSession()

      if (error || !session) {
        setStatus('error')
        setMessage('Please check your email and click the confirmation link, then return here.')
        return
      }

      setStatus('success')
      setMessage('Email confirmed! Redirecting to setup wizard...')

      setTimeout(() => {
        router.push(redirectTo)
        router.refresh()
      }, 1500)
    }

    checkSession()
  }, [redirectTo, router])

  const loadingView = (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center py-12 px-4">
      <div className="text-center max-w-md">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-emerald-950/50 border border-emerald-800 flex items-center justify-center animate-pulse">
          <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">Confirming your email…</h1>
        <p className="text-neutral-400">Please wait while we verify your session</p>
      </div>
    </div>
  )

  const successView = (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center py-12 px-4">
      <div className="text-center max-w-md">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-emerald-950/50 border border-emerald-800 flex items-center justify-center">
          <CheckCircle className="w-8 h-8 text-emerald-400" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">Email confirmed!</h1>
        <p className="text-neutral-400 mb-6">{message}</p>
        <Link
          href={redirectTo}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg transition-colors"
        >
          Continue to Setup <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  )

  const errorView = (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center py-12 px-4">
      <div className="text-center max-w-md">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-red-950/50 border border-red-800 flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-red-400" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">Confirmation needed</h1>
        <p className="text-neutral-400 mb-6">{message}</p>
        <div className="space-y-3">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-white font-semibold rounded-lg transition-colors"
          >
            <Mail className="w-4 h-4" />
            Resend confirmation email
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg transition-colors"
          >
            Back to sign in <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  )

  if (status === 'loading') return loadingView
  if (status === 'success') return successView
  return errorView
}

export default function AuthConfirmPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-950 flex items-center justify-center"><Loader2 className="w-8 h-8 text-emerald-400 animate-spin" /></div>}>
      <AuthConfirmPageContent />
    </Suspense>
  )
}