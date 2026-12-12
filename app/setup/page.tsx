'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SetupWizardForm } from '@/components/setup/SetupWizardForm';
import { SetupFormData } from '@/lib/validations/setup';
import { completeSetupWizard } from '@/lib/actions/setup';
import { createBrowserSupabaseClient } from '@/lib/supabase/browser';

export default function SetupPage() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSetupSubmit = async (data: SetupFormData) => {
    setIsSubmitting(true);
    try {
      const result = await completeSetupWizard(data);
      if (result.success) {
        try {
          if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
            await createBrowserSupabaseClient().auth.refreshSession();
          }
        } catch {
          // Safe fallback if browser session refresh runs in a mocked test env
        }
        router.push('/threads');
        router.refresh();
      } else {
        alert(result.error || 'Failed to complete setup');
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Setup network error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto flex flex-col items-center space-y-6">
        <SetupWizardForm onSubmit={handleSetupSubmit} isSubmitting={isSubmitting} />
      </div>
    </div>
  );
}