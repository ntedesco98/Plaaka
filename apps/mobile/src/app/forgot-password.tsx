import { Stack } from 'expo-router';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'Reset password' }} />
      <ForgotPasswordScreen />
    </>
  );
}
