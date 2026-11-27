import { colors, radius, spacing, typography, type ColorTokens } from './themes.js';

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function vars(c: ColorTokens): string {
  return Object.entries(c)
    .map(([k, v]) => `  --color-${kebab(k)}: ${v};`)
    .join('\n');
}

/**
 * CSS custom properties for the web app.
 * - `data-theme="light|dark"` on <html> forces a theme (user setting).
 * - With no attribute (preference "system"), `prefers-color-scheme` decides.
 */
export function buildCssVariables(): string {
  const shared = [
    ...Object.entries(spacing).map(([k, v]) => `  --space-${k}: ${v / 16}rem;`),
    ...Object.entries(radius).map(([k, v]) => `  --radius-${k}: ${v}px;`),
    ...Object.entries(typography.size).map(([k, v]) => `  --font-size-${k}: ${v / 16}rem;`),
    `  --font-sans: ${typography.fontFamily.sans};`,
    `  --touch-target: 2.75rem;`,
  ].join('\n');

  return `:root {\n${shared}\n${vars(colors.light)}\n  color-scheme: light;\n}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {\n${vars(colors.dark)}\n    color-scheme: dark;\n  }
}
:root[data-theme='dark'] {\n${vars(colors.dark)}\n  color-scheme: dark;\n}
`;
}
