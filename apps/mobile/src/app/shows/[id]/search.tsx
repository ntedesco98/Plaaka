import { Stack, useLocalSearchParams } from 'expo-router';
import { ShowSearchScreen } from '@/screens/ShowSearchScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Search the show' }} />
      <ShowSearchScreen showId={id} />
    </>
  );
}
