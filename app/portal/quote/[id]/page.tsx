import { Suspense } from 'react';
import { QuotePortalClient } from '@/components/deals/QuotePortalClient';

async function QuotePortalLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <QuotePortalClient quoteId={id} />;
}

export default function QuotePortalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-500">
          Loading proposal portal...
        </div>
      }
    >
      <QuotePortalLoader params={params} />
    </Suspense>
  );
}
