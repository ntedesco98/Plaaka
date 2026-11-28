import type { Metadata } from 'next';
import { Portfolio } from './Portfolio';

export const metadata: Metadata = { title: 'My cards' };

export default function CardsPage() {
  return <Portfolio />;
}
