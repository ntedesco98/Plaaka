import { Stack } from 'expo-router';
import { CaptureScreen } from '@/screens/CaptureScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'Add a card' }} />
      <CaptureScreen />
    </>
  );
}
