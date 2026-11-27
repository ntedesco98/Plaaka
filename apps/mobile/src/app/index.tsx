import { spacing, typography } from '@plaaka/tokens';
import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Logo } from '@/components/Logo';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { useTheme } from '@/theme/ThemeProvider';

export default function HomeScreen() {
  const { colors } = useTheme();
  return (
    <>
      <Stack.Screen options={{ headerTitle: () => <Logo height={22} />, headerTitleAlign: 'center' }} />
      <ScrollView contentContainerStyle={styles.container} contentInsetAdjustmentBehavior="automatic">
        <Logo variant="mark" height={64} label={null} />
        <Text accessibilityRole="header" style={[styles.h1, { color: colors.text }]}>
          See every card at the show.
        </Text>
        <Text style={[styles.lede, { color: colors.textMuted }]}>
          Build your portfolio, register for card shows near you, and at the show, search what every attendee
          brought — then message them to meet up on the floor.
        </Text>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.h2, { color: colors.text }]}>
            Appearance
          </Text>
          <ThemeSwitcher />
        </View>
      </ScrollView>
    </>
  );
}

// No fixed heights on text containers, so Dynamic Type / font scaling can grow freely.
const styles = StyleSheet.create({
  container: { padding: spacing[5], gap: spacing[4] },
  h1: { fontSize: typography.size.xxl, fontWeight: typography.weight.bold },
  h2: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  lede: { fontSize: typography.size.md, lineHeight: typography.size.md * typography.lineHeight },
  section: { gap: spacing[3], marginTop: spacing[4] },
});
