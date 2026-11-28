import { describe, expect, it } from 'vitest';
import { describeCard, formatPrice } from './index.js';

describe('describeCard (alt text)', () => {
  it('matches the build prompt example', () => {
    expect(
      describeCard({
        details: { year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', name: 'Shohei Ohtani', cardNumber: '150', parallel: 'Refractor' },
        grading: { graded: true, company: 'PSA', grade: '10' },
        askingPrice: { amountMinor: 45000, currency: 'USD' },
      }),
    ).toBe('2018 Topps Chrome Shohei Ohtani #150 Refractor, PSA 10, asking $450');
  });

  it('includes rookie, autograph and serial numbering; omits the base parallel', () => {
    expect(
      describeCard({
        details: { year: 2019, manufacturer: 'Panini', setName: 'Prizm', name: 'Zion Williamson', cardNumber: '#248', parallel: 'Base', rookie: true, autograph: true, printRun: 99, serialNumber: 23 },
      }),
    ).toBe('2019 Panini Prizm Zion Williamson #248, Rookie, Autograph, numbered 23/99');
  });

  it('falls back gracefully for unidentified cards', () => {
    expect(describeCard({ details: {} })).toBe('Unidentified card');
  });

  it('formats CAD distinctly', () => {
    expect(formatPrice({ amountMinor: 1250, currency: 'CAD' })).toBe('CA$12.50');
  });
});
