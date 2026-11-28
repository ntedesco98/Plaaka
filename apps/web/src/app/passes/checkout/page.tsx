import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutView } from './CheckoutView';

export const metadata: Metadata = { title: 'Buy show passes', robots: { index: false } };

export default function CheckoutPage() {
  return (
    <div className="narrow">
      <Suspense fallback={<p role="status">Loading checkout…</p>}>
        <CheckoutView />
      </Suspense>
    </div>
  );
}
