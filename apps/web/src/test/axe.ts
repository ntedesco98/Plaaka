import axe from 'axe-core';

/** Runs axe with WCAG 2.0/2.1/2.2 A + AA rules and returns violations. */
export async function axeViolations(container: Element) {
  const results = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    // jsdom cannot compute layout/colour; contrast is covered by @plaaka/tokens tests.
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}
