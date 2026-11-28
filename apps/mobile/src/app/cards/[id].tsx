import { Stack, useLocalSearchParams } from 'expo-router';
import { CardDetailScreen } from '@/screens/CardDetailScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Card' }} />
      <CardDetailScreen id={id} />
    </>
  );
}
