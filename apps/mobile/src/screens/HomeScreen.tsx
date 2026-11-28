import { useRouter } from 'expo-router';
import { ScrollView } from 'react-native';
import { Logo } from '@/components/Logo';
import { useSession } from '@/lib/session';
import { Body, Button, Heading, styles } from '@/ui/primitives';

export function HomeScreen() {
  const router = useRouter();
  const { me, loading } = useSession();
  return (
    <ScrollView contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic">
      <Logo variant="mark" height={64} label={null} />
      <Heading>{me ? `Welcome, ${me.username}` : 'See every card at the show.'}</Heading>
      <Body muted>
        Build your portfolio, register for card shows near you, and at the show, search what every attendee brought — then message them to
        meet up on the floor.
      </Body>
      {loading ? null : me ? (
        <>
          <Button label="Find card shows" onPress={() => router.push('/shows')} />
          <Button variant="secondary" label="My cards" onPress={() => router.push('/cards')} />
          <Button variant="secondary" label="Add a card" onPress={() => router.push('/cards/capture')} />
          <Button variant="secondary" label="Settings" onPress={() => router.push('/settings')} />
        </>
      ) : (
        <>
          <Button label="Create your free account" onPress={() => router.push('/signup')} />
          <Button variant="secondary" label="Find card shows" onPress={() => router.push('/shows')} />
          <Button variant="secondary" label="Sign in" onPress={() => router.push('/login')} />
        </>
      )}
    </ScrollView>
  );
}
