import { describe, expect, it } from 'vitest';
import { mark, toSvg, wordmark } from './index.js';

describe('brand svg', () => {
  it('labels meaningful logos for assistive tech', () => {
    const svg = toSvg(wordmark, { color: '#2F4429', title: 'Plaaka' });
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Plaaka"');
    expect(svg).toContain('<title>Plaaka</title>');
  });
  it('hides decorative logos', () => {
    expect(toSvg(mark, { color: '#000000' })).toContain('aria-hidden="true"');
  });
  it('expands the viewBox by the padding', () => {
    expect(toSvg(mark, { color: '#000000', padding: 20 })).toContain('viewBox="-20 -20 240 240"');
  });
  it('escapes titles', () => {
    expect(toSvg(mark, { color: '#000', title: '<x>' })).toContain('&lt;x&gt;');
  });
});
