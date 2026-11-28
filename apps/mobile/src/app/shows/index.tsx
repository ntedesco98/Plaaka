import { Stack } from 'expo-router';
import { ShowsScreen } from '@/screens/ShowsScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'Card shows' }} />
      <ShowsScreen />
    </>
  );
}
