import type { Metadata } from 'next';
import { ShowDetailView } from './ShowDetailView';

export const metadata: Metadata = { title: 'Card show' };

export default async function ShowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="narrow">
      <ShowDetailView id={id} />
    </div>
  );
}
