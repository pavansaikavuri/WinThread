'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SetupWizardForm } from '@/components/setup/SetupWizardForm';
import { SetupFormData } from '@/lib/validations/setup';
import { completeSetupWizard } from '@/lib/actions/setup';

export default function SetupPage() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSetupSubmit = async (data: SetupFormData) => {
    setIsSubmitting(true);
    try {
      const result = await completeSetupWizard(data);
      if (result.success) {
        router.push('/threads');
      } else {
        alert(result.error || 'Failed to complete setup');
      }
    } catch (err: any) {
      alert(err.message || 'Setup network error');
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