import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VerifyEmail } from './VerifyEmail';

export const metadata: Metadata = { title: 'Confirm email', referrer: 'no-referrer' };

export default function VerifyEmailPage() {
  return (
    <div className="narrow">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <VerifyEmail />
      </Suspense>
    </div>
  );
}
