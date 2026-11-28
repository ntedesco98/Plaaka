import { Stack, useLocalSearchParams } from 'expo-router';
import { ChatScreen } from '@/screens/ChatScreen';

export default function Route() {
  const { cid } = useLocalSearchParams<{ id: string; cid: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Chat' }} />
      <ChatScreen conversationId={cid} />
    </>
  );
}
