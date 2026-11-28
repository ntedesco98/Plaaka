import { Stack, useLocalSearchParams } from 'expo-router';
import { ConversationsScreen } from '@/screens/ConversationsScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Messages' }} />
      <ConversationsScreen showId={id} />
    </>
  );
}
