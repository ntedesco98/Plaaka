import { Stack } from 'expo-router';
import { PortfolioScreen } from '@/screens/PortfolioScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: 'My cards' }} />
      <PortfolioScreen />
    </>
  );
}
