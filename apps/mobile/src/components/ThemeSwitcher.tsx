import { minTouchTarget, radius, spacing, typography } from '@plaaka/tokens';
import type { ThemePreference } from '@plaaka/types';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { announce } from '@/lib/announce';
import { useTheme } from '@/theme/ThemeProvider';

const OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function ThemeSwitcher() {
  const { preference, setPreference, colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={styles.row}>
      {OPTIONS.map((o, i) => {
        const selected = preference === o.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityHint={`${i + 1} of ${OPTIONS.length}`}
            accessibilityState={{ checked: selected }}
            onPress={() => {
              setPreference(o.value);
              announce(`${o.label} theme`);
            }}
            style={({ pressed }) => [
              styles.option,
              {
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary : pressed ? colors.surfaceAlt : 'transparent',
              },
            ]}
          >
            {/* Selected state is shown by fill AND a check mark, never colour alone. */}
            <Text style={[styles.label, { color: selected ? colors.onPrimary : colors.text }]}>
              {selected ? '✓ ' : ''}
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  option: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing[4],
    borderWidth: 1,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  label: { fontSize: typography.size.md, fontWeight: typography.weight.semibold },
});
