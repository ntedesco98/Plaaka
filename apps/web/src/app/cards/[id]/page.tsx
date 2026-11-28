import type { Metadata } from 'next';
import { CardDetail } from './CardDetail';

export const metadata: Metadata = { title: 'Card' };

export default async function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="narrow">
      <CardDetail id={id} />
    </div>
  );
}
