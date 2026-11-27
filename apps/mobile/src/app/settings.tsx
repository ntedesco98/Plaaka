import { Stack } from 'expo-router';
import { SettingsScreen } from '@/screens/SettingsScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'Settings' }} />
      <SettingsScreen />
    </>
  );
}
