import { analyzeFrame, GuidanceEngine, SIDE_DONE, type Frame, type Side } from '@plaaka/card-vision';

export interface CaptureIO {
  /** Low-quality, silent snapshot of the preview (for analysis). */
  snapshot(): Promise<string>;
  /** Full-quality photo. */
  photo(): Promise<string>;
  sample(uri: string): Promise<Frame>;
  speak(message: string, interrupt?: boolean): void;
  onGuidance(message: string): void;
  onCaptured(side: Side, uri: string): void;
  haptic(): void;
}

/**
 * Drives guided capture: sample the preview → analyse → speak guidance → auto-capture the
 * front, ask the user to flip, auto-capture the back. Independent of the camera component,
 * so it is unit-tested with scripted frames.
 */
export class CaptureController {
  side: Side = 'front';
  private engine = new GuidanceEngine();
  private busy = false;
  private stopped = false;

  constructor(private readonly io: CaptureIO) {}

  stop() {
    this.stopped = true;
  }

  /** One sampling tick. Returns false once both sides are captured. */
  async tick(): Promise<boolean> {
    if (this.stopped || this.busy) return !this.stopped;
    this.busy = true;
    try {
      const frame = await this.io.sample(await this.io.snapshot());
      const step = this.engine.next(analyzeFrame(frame));
      this.io.onGuidance(step.message);
      if (step.speak) this.io.speak(step.message);
      if (step.capture) await this.capture();
    } finally {
      this.busy = false;
    }
    return !this.stopped;
  }

  /** Manual shutter (always available) or auto-capture. */
  async capture(): Promise<void> {
    const uri = await this.io.photo();
    this.io.haptic();
    const side = this.side;
    this.io.onCaptured(side, uri);
    this.io.speak(SIDE_DONE[side], true);
    this.io.onGuidance(SIDE_DONE[side]);
    if (side === 'front') {
      this.side = 'back';
      this.engine.reset();
    } else {
      this.stopped = true;
    }
  }
}
