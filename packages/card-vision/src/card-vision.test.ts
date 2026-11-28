import { describe, expect, it } from 'vitest';
import { analyzeFrame, GuidanceEngine, MESSAGES, SIDE_DONE, type Frame } from './index.js';

/** Synthetic preview frame: a table, a card with printed detail, optional glare and blur. */
function frame(o: { cx?: number; cy?: number; cw?: number; glare?: boolean; blur?: boolean; noCard?: boolean; W?: number; H?: number } = {}): Frame {
  const W = o.W ?? 160;
  const H = o.H ?? 213;
  const data = new Uint8Array(W * H * 4);
  const cw = Math.round(o.cw ?? W * 0.6);
  const ch = Math.round(cw * 1.4);
  const x0 = Math.round((o.cx ?? 0.5) * W - cw / 2);
  const y0 = Math.round((o.cy ?? 0.5) * H - ch / 2);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let c: [number, number, number] = [40, 90, 50]; // green table
      const inCard = !o.noCard && x >= x0 && x < x0 + cw && y >= y0 && y < y0 + ch;
      if (inCard) {
        // Card stock with "printed" detail: high-frequency stripes and blocks.
        const detail = o.blur ? 0 : ((x >> 1) + (y >> 2)) % 3 === 0 ? 1 : 0;
        c = detail ? [30, 30, 40] : [235, 225, 205];
        if (o.glare && x < x0 + cw * 0.5 && y < y0 + ch * 0.3) c = [255, 255, 255];
      }
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}

describe('analyzeFrame', () => {
  it('detects a centred card and its box', () => {
    const a = analyzeFrame(frame());
    expect(a.cardDetected).toBe(true);
    expect(a.fill).toBeGreaterThan(0.35);
    expect(Math.abs(a.offsetX)).toBeLessThan(0.02);
    expect(a.cutOff).toBe(false);
  });
  it('reports nothing on an empty table', () => {
    expect(analyzeFrame(frame({ noCard: true })).cardDetected).toBe(false);
  });
  it('measures glare and blur', () => {
    expect(analyzeFrame(frame({ glare: true })).glare).toBeGreaterThan(0.1);
    expect(analyzeFrame(frame()).glare).toBe(0);
    expect(analyzeFrame(frame({ blur: true })).sharpness).toBeLessThan(analyzeFrame(frame()).sharpness / 5);
  });
});

describe('spoken guidance', () => {
  const step = (e: GuidanceEngine, f: Frame) => e.next(analyzeFrame(f));
  it('says "card detected" first, then the correction', () => {
    const e = new GuidanceEngine({ now: () => 0 });
    expect(step(e, frame({ cw: 40 })).message).toBe(MESSAGES.card_detected);
    expect(step(e, frame({ cw: 40 })).message).toBe(MESSAGES.move_closer);
  });
  it.each([
    [{ cw: 40 }, 'move_closer'],
    [{ cw: 150 }, 'move_back'],
    [{ cx: 0.72 }, 'move_right'],
    [{ cx: 0.3 }, 'move_left'],
    [{ glare: true }, 'glare'],
    [{ blur: true }, 'blurry'],
    [{}, 'hold_still'],
  ] as const)('%o → %s', (opts, code) => {
    const e = new GuidanceEngine({ now: () => 0 });
    step(e, frame(opts)); // consumes the "card detected" announcement
    expect(step(e, frame(opts)).code).toBe(code);
  });
  it('auto-captures only after the card is steady and well framed for several samples', () => {
    const e = new GuidanceEngine({ stableFrames: 3, now: () => 0 });
    const results = [frame(), frame(), frame(), frame()].map((f) => step(e, f));
    expect(results.map((r) => r.capture)).toEqual([false, false, false, true]);
    expect(results[3]!.message).toBe(MESSAGES.capture);
  });
  it('does not repeat the same phrase every frame', () => {
    let t = 0;
    const e = new GuidanceEngine({ minRepeatMs: 2500, now: () => t });
    step(e, frame({ cw: 40 }));
    const spoken = [];
    for (let i = 0; i < 10; i++) {
      t += 400;
      spoken.push(step(e, frame({ cw: 40 })).speak);
    }
    expect(spoken.filter(Boolean)).toHaveLength(1 + 0);
  });
  it('has the side-complete phrases from the build prompt', () => {
    expect(SIDE_DONE.front).toBe('Front captured, now flip the card');
  });
});
