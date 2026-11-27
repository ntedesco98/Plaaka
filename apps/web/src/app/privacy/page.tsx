import type { Metadata } from 'next';
import { privacyPolicy } from '@plaaka/legal';
import { LegalDocumentView } from '@/components/LegalDocumentView';

export const metadata: Metadata = { title: 'Privacy Policy' };

export default function PrivacyPage() {
  return <LegalDocumentView doc={privacyPolicy} />;
}
