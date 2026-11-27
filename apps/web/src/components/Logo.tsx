import { mark, wordmark, type StrokeLogo } from '@plaaka/brand';

interface LogoProps {
  variant?: 'wordmark' | 'mark';
  /** Rendered height in CSS px; width follows the aspect ratio. */
  height?: number;
  /** Accessible name. Pass `null` when adjacent text already names the brand. */
  label?: string | null;
  className?: string;
}

export function Logo({ variant = 'wordmark', height = 32, label = 'Plaaka', className }: LogoProps) {
  const logo: StrokeLogo = variant === 'mark' ? mark : wordmark;
  const width = (logo.width / logo.height) * height;
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };
  return (
    <svg viewBox={logo.viewBox} width={width} height={height} className={className} focusable="false" {...a11y}>
      <g
        fill="none"
        stroke="var(--color-brand-mark)"
        strokeWidth={logo.strokeWidth}
        strokeLinecap={logo.linecap}
        strokeLinejoin={logo.linejoin}
      >
        {logo.paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
