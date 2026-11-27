'use client';

/**
 * Polite screen-reader announcement through a persistent live region in the layout.
 * Text is cleared first so repeating the same message is announced again.
 */
export function announce(message: string): void {
  const region = document.getElementById('sr-announcer');
  if (!region) return;
  region.textContent = '';
  window.setTimeout(() => {
    region.textContent = message;
  }, 50);
}
