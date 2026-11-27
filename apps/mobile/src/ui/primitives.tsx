import { minTouchTarget, radius, spacing, typography } from '@plaaka/tokens';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

export function Heading({ children, level = 1, focusOnMount = false }: { children: string; level?: 1 | 2; focusOnMount?: boolean }) {
  const { colors } = useTheme();
  const ref = useRef<React.ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (!focusOnMount) return;
    const node = findNodeHandle(ref.current);
    // Move the screen reader to the new step's heading (VoiceOver/TalkBack equivalent of focusing an h1).
    if (node) setTimeout(() => AccessibilityInfo.setAccessibilityFocus(node), 300);
  }, [focusOnMount]);
  return (
    <Text ref={ref} accessibilityRole="header" style={[level === 1 ? styles.h1 : styles.h2, { color: colors.text }]}>
      {children}
    </Text>
  );
}

export function Body({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  const { colors } = useTheme();
  return <Text style={[styles.body, { color: muted ? colors.textMuted : colors.text }]}>{children}</Text>;
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  busy?: boolean;
  disabled?: boolean;
  hint?: string;
}

export function Button({ label, onPress, variant = 'primary', busy = false, disabled = false, hint }: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || busy;
  const bg = variant === 'primary' ? colors.primary : 'transparent';
  const fg = variant === 'primary' ? colors.onPrimary : variant === 'danger' ? colors.danger : variant === 'link' ? colors.link : colors.text;
  const border = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : variant === 'link' ? 'transparent' : colors.border;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'link' && styles.linkButton,
        { backgroundColor: bg, borderColor: border, opacity: inactive ? 0.6 : pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator color={fg} accessibilityElementsHidden importantForAccessibility="no" /> : null}
      <Text style={[styles.buttonText, { color: fg }, variant === 'link' && styles.underline]}>{label}</Text>
    </Pressable>
  );
}

interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
}

/** Labelled text input. The label, hint and error are all exposed to VoiceOver/TalkBack. */
export function Field({ label, hint, error, optional, secureTextEntry, ...input }: FieldProps) {
  const { colors } = useTheme();
  const [reveal, setReveal] = useState(false);
  const fullLabel = `${label}${optional ? ', optional' : ''}`;
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]} accessibilityElementsHidden importantForAccessibility="no">
        {label}
        {optional ? <Text style={{ color: colors.textMuted, fontWeight: '400' }}> (optional)</Text> : null}
      </Text>
      {hint ? (
        <Text style={[styles.hint, { color: colors.textMuted }]} accessibilityElementsHidden importantForAccessibility="no">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text style={[styles.error, { color: colors.danger }]} accessibilityElementsHidden importantForAccessibility="no">
          ⚠ {error}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={error ? `${fullLabel}, error: ${error}` : fullLabel}
        accessibilityHint={hint}
        placeholderTextColor={colors.textMuted}
        secureTextEntry={secureTextEntry && !reveal}
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.surface, borderColor: error ? colors.danger : colors.border, borderWidth: error ? 2 : 1 },
        ]}
        {...input}
      />
      {secureTextEntry ? (
        <Button
          variant="link"
          label={reveal ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          onPress={() => setReveal((r) => !r)}
        />
      ) : null}
    </View>
  );
}

/** Error summary that is announced when it appears (WCAG 4.1.3). */
export function ErrorSummary({ form, fields = {}, labels = {} }: { form?: string; fields?: Record<string, string>; labels?: Record<string, string> }) {
  const { colors } = useTheme();
  const items = [...(form ? [form] : []), ...Object.entries(fields).map(([k, v]) => (labels[k] ? `${labels[k]}: ${v}` : v))];
  const text = items.join('. ');
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(`There’s a problem. ${text}`);
  }, [text]);
  if (!items.length) return null;
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.summary, { borderColor: colors.danger }]}>
      <Text style={[styles.h2, { color: colors.text }]}>There’s a problem</Text>
      {items.map((i) => (
        <Text key={i} style={[styles.body, { color: colors.danger, fontWeight: '600' }]}>
          • {i}
        </Text>
      ))}
    </View>
  );
}

export function Card({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  const { colors } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: danger ? colors.danger : colors.divider }]}>{children}</View>;
}

export const styles = StyleSheet.create({
  h1: { fontSize: typography.size.xxl, fontWeight: typography.weight.bold },
  h2: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  body: { fontSize: typography.size.md, lineHeight: typography.size.md * typography.lineHeight },
  button: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing[5],
    borderRadius: radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing[2],
  },
  linkButton: { paddingHorizontal: 0, alignSelf: 'flex-start' },
  buttonText: { fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  underline: { textDecorationLine: 'underline' },
  field: { gap: spacing[1] },
  label: { fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  hint: { fontSize: typography.size.sm },
  error: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold },
  input: { minHeight: minTouchTarget, borderRadius: radius.sm, paddingHorizontal: spacing[3], paddingVertical: spacing[2], fontSize: typography.size.md },
  summary: { borderWidth: 3, borderRadius: radius.md, padding: spacing[4], gap: spacing[1] },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing[4], gap: spacing[3] },
  screen: { padding: spacing[5], gap: spacing[4], paddingBottom: spacing[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
});
