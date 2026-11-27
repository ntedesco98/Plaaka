import { Stack } from 'expo-router';
import { SignupScreen } from '@/screens/SignupScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'Create account' }} />
      <SignupScreen />
    </>
  );
}
