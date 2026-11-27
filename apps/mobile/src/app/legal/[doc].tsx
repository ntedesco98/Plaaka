import { legalDocuments } from '@plaaka/legal';
import { Stack, useLocalSearchParams } from 'expo-router';
import { LegalScreen } from '@/screens/LegalScreen';

export default function LegalRoute() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const d = doc === 'terms' ? legalDocuments.terms : legalDocuments.privacy;
  return (
    <>
      <Stack.Screen options={{ title: d.title }} />
      <LegalScreen doc={d} />
    </>
  );
}
