import { describe, expect, it } from 'vitest';
import { DRAFT_NOTICE, privacyPolicy, termsOfService } from './index.js';

const text = (d: typeof privacyPolicy) =>
  d.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...(s.bullets ?? [])]).join(' ').toLowerCase();

describe('legal drafts', () => {
  it('are clearly marked as drafts needing lawyer review', () => {
    expect(privacyPolicy.draftNotice).toBe(DRAFT_NOTICE);
    expect(termsOfService.draftNotice).toBe(DRAFT_NOTICE);
  });

  it('privacy policy covers required topics (build prompt §16)', () => {
    const t = text(privacyPolicy);
    for (const topic of ['location', 'retention', '18', 'encrypted', 'exif', 'delete', 'ccpa', 'pipeda', 'law 25']) {
      expect(t, topic).toContain(topic);
    }
  });

  it('terms cover required topics (build prompt §16)', () => {
    const t = text(termsOfService);
    for (const topic of ['18', 'only after your entry', 'once per show', 'permanently deleted', 'own risk', 'vendor', 'prohibited', 'remove']) {
      expect(t, topic).toContain(topic);
    }
  });

  it('section ids are unique (used as anchors)', () => {
    for (const d of [privacyPolicy, termsOfService]) {
      const ids = d.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
