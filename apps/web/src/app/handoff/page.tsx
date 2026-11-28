import type { Metadata } from 'next';
import { HandoffView } from './HandoffView';

export const metadata: Metadata = { title: 'Opening checkout', robots: { index: false } };

export default function HandoffPage() {
  return (
    <div className="narrow">
      <HandoffView />
    </div>
  );
}
