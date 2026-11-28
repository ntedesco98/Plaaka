import { Stack, useLocalSearchParams } from 'expo-router';
import { ShowDetailScreen } from '@/screens/ShowDetailScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Show' }} />
      <ShowDetailScreen id={id} />
    </>
  );
}
