import { mark, wordmark } from '@plaaka/brand';
import Svg, { G, Path } from 'react-native-svg';
import { useTheme } from '@/theme/ThemeProvider';

interface LogoProps {
  variant?: 'wordmark' | 'mark';
  height?: number;
  /** Accessible name; `null` hides the logo from screen readers when nearby text names the brand. */
  label?: string | null;
}

export function Logo({ variant = 'wordmark', height = 32, label = 'Plaaka' }: LogoProps) {
  const { colors } = useTheme();
  const logo = variant === 'mark' ? mark : wordmark;
  const width = (logo.width / logo.height) * height;
  const a11y = label
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label }
    : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  return (
    <Svg viewBox={logo.viewBox} width={width} height={height} testID={`logo-${variant}`} {...a11y}>
      <G fill="none" stroke={colors.brandMark} strokeWidth={logo.strokeWidth} strokeLinecap={logo.linecap} strokeLinejoin={logo.linejoin}>
        {logo.paths.map((d) => (
          <Path key={d} d={d} />
        ))}
      </G>
    </Svg>
  );
}
