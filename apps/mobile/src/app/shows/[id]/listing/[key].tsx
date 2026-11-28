import { Stack, useLocalSearchParams } from 'expo-router';
import { ListingScreen } from '@/screens/ListingScreen';

export default function Route() {
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Who has it' }} />
      <ListingScreen showId={id} listingKey={key} />
    </>
  );
}
