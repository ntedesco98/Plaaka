import { Stack } from 'expo-router';
import { Logo } from '@/components/Logo';
import { HomeScreen } from '@/screens/HomeScreen';

export default function Index() {
  return (
    <>
      <Stack.Screen options={{ headerTitle: () => <Logo height={22} />, headerTitleAlign: 'center' }} />
      <HomeScreen />
    </>
  );
}
