import { iou, THRESHOLDS, type FrameAnalysis } from './analyze.js';

export type Side = 'front' | 'back';

export type GuidanceCode =
  | 'searching'
  | 'card_detected'
  | 'move_closer'
  | 'move_back'
  | 'move_left'
  | 'move_right'
  | 'move_up'
  | 'move_down'
  | 'glare'
  | 'blurry'
  | 'hold_still'
  | 'capture';

/** What is spoken (and shown) for each state. Short, action-first phrases. */
export const MESSAGES: Record<GuidanceCode, string> = {
  searching: 'Point the camera at the card',
  card_detected: 'Card detected',
  move_closer: 'Move closer',
  move_back: 'Move back a little',
  move_left: 'Move the camera left',
  move_right: 'Move the camera right',
  move_up: 'Move the camera up',
  move_down: 'Move the camera down',
  glare: 'Glare on the card. Tilt it slightly',
  blurry: 'Hold steady, the picture is blurry',
  hold_still: 'Hold still',
  capture: 'Capturing',
};

export const SIDE_DONE: Record<Side, string> = {
  front: 'Front captured, now flip the card',
  back: 'Back captured',
};

export interface GuidanceStep {
  code: GuidanceCode;
  message: string;
  /** True when this message should be spoken now (changed, and not spoken too recently). */
  speak: boolean;
  /** True when the frame is good and has been stable long enough to take the photo. */
  capture: boolean;
}

/**
 * Turns per-frame analysis into calm, non-repetitive spoken guidance and decides when
 * to auto-capture: the card must be well framed, glare-free and sharp for `stableFrames`
 * consecutive samples with little movement.
 */
export class GuidanceEngine {
  private lastSpoken: GuidanceCode | null = null;
  private lastSpokenAt = -Infinity;
  private stable = 0;
  private prevBox: FrameAnalysis['box'] = null;
  private announcedDetected = false;

  constructor(
    private readonly opts: { stableFrames?: number; minRepeatMs?: number; now?: () => number } = {},
  ) {}

  reset(): void {
    this.lastSpoken = null;
    this.lastSpokenAt = -Infinity;
    this.stable = 0;
    this.prevBox = null;
    this.announcedDetected = false;
  }

  next(a: FrameAnalysis): GuidanceStep {
    const code = this.classify(a);
    const steady = !!(a.box && this.prevBox && iou(a.box, this.prevBox) > 0.85);
    this.prevBox = a.box;
    this.stable = code === 'hold_still' && steady ? this.stable + 1 : 0;
    const capture = code === 'hold_still' && this.stable >= (this.opts.stableFrames ?? 3);

    // First sighting of a card gets its own announcement before any correction.
    let spoken: GuidanceCode = capture ? 'capture' : code;
    if (a.cardDetected && !this.announcedDetected) {
      spoken = 'card_detected';
      this.announcedDetected = true;
    }
    if (!a.cardDetected) this.announcedDetected = false;

    const now = (this.opts.now ?? Date.now)();
    const minRepeat = this.opts.minRepeatMs ?? 2500;
    const speak = spoken !== this.lastSpoken || now - this.lastSpokenAt > minRepeat * 2;
    if (speak) {
      this.lastSpoken = spoken;
      this.lastSpokenAt = now;
    }
    return { code: spoken, message: MESSAGES[spoken], speak, capture };
  }

  private classify(a: FrameAnalysis): GuidanceCode {
    if (!a.cardDetected) return a.cutOff && a.fill > 0.6 ? 'move_back' : 'searching';
    if (a.cutOff || a.fill > THRESHOLDS.maxFill) return 'move_back';
    if (a.fill < THRESHOLDS.minFill) return 'move_closer';
    if (Math.abs(a.offsetX) > THRESHOLDS.maxOffset || Math.abs(a.offsetY) > THRESHOLDS.maxOffset) {
      // Card appears right of centre → move the camera right to centre it.
      if (Math.abs(a.offsetX) >= Math.abs(a.offsetY)) return a.offsetX > 0 ? 'move_right' : 'move_left';
      return a.offsetY > 0 ? 'move_down' : 'move_up';
    }
    if (a.glare > THRESHOLDS.glare) return 'glare';
    if (a.sharpness < THRESHOLDS.minSharpness) return 'blurry';
    return 'hold_still';
  }
}
