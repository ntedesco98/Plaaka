import type { Metadata } from 'next';
import { UploadCard } from './UploadCard';

export const metadata: Metadata = { title: 'Add a card' };

export default function NewCardPage() {
  return (
    <div className="narrow">
      <UploadCard />
    </div>
  );
}
