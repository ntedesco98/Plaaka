import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPassword } from './ResetPassword';

export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' };

export default function ResetPasswordPage() {
  return (
    <div className="narrow">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <ResetPassword />
      </Suspense>
    </div>
  );
}
