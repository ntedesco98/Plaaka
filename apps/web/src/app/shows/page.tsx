import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ShowsCalendar } from './ShowsCalendar';

export const metadata: Metadata = { title: 'Card shows' };

export default function ShowsPage() {
  return (
    <Suspense fallback={<p role="status">Loading shows…</p>}>
      <ShowsCalendar />
    </Suspense>
  );
}
