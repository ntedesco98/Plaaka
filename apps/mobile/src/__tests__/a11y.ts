import { minTouchTarget } from '@plaaka/tokens';
import { StyleSheet } from 'react-native';
import type { TestInstance } from 'test-renderer';

type Node = TestInstance | string;

/**
 * Screen-reader audit of a rendered screen (the mobile counterpart of axe):
 * - every pressable has an accessibilityRole and an accessible name
 * - every text input has an accessibilityLabel
 * - every pressable meets the 44pt minimum touch target
 */
export function a11yAudit(container: TestInstance): string[] {
  const problems: string[] = [];
  // Scroll containers carry gesture responders (e.g. swipe between weeks) but aren't tappable controls.
  const isPressable = (n: TestInstance) => !/ScrollView/.test(n.type) && (typeof n.props.onClick === 'function' || typeof n.props.onResponderRelease === 'function');
  const isInput = (n: TestInstance) => typeof n.props.onChangeText === 'function' || /TextInput/.test(n.type);
  for (const n of container.queryAll((i) => isInput(i) || isPressable(i))) {
    const label = n.props.accessibilityLabel as string | undefined;
    const name = `${n.type} "${label ?? textOf(n)}"`;
    if (isInput(n)) {
      if (!label) problems.push(`input without accessibilityLabel: ${name}`);
      continue;
    }
    if (!n.props.accessibilityRole && !n.props.role) problems.push(`pressable without role: ${name}`);
    if (!label && !textOf(n)) problems.push(`pressable without name: ${name}`);
    const style = StyleSheet.flatten(n.props.style) as { minHeight?: number; height?: number } | undefined;
    const h = style?.minHeight ?? style?.height ?? 0;
    if (h < minTouchTarget) problems.push(`touch target under ${minTouchTarget}pt (${h}): ${name}`);
  }
  return problems;
}

function textOf(n: Node): string {
  if (typeof n === 'string') return n;
  return n.children.map(textOf).join('').trim();
}
