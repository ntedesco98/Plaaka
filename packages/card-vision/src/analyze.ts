/**
 * On-device frame analysis for guided card capture (build prompt §4).
 * Pure TypeScript on a small RGBA frame (≈160 px wide), so it runs in the JS thread on
 * every preview sample and is fully unit-testable. It detects the card's bounding box
 * against the background, how much of the frame it fills, glare, blur and centring.
 */
export interface Frame {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameAnalysis {
  cardDetected: boolean;
  box: Box | null;
  /** Card area ÷ frame area. */
  fill: number;
  /** Card centre offset from frame centre, as a fraction of frame size (−0.5…0.5). */
  offsetX: number;
  offsetY: number;
  /** Touches 2+ frame edges: the card is probably cut off. */
  cutOff: boolean;
  /** Share of card pixels that are blown-out highlights. */
  glare: number;
  /** Variance of the Laplacian inside the card: low means blurry. */
  sharpness: number;
}

export const THRESHOLDS = {
  minFill: 0.3,
  maxFill: 0.9,
  maxOffset: 0.14,
  glare: 0.03,
  minSharpness: 60,
  minAspect: 1.2,
  maxAspect: 1.85,
};

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export function analyzeFrame(f: Frame): FrameAnalysis {
  const { width: W, height: H, data } = f;
  const px = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return [data[i]!, data[i + 1]!, data[i + 2]!] as const;
  };

  // 1. Background colour = median of the outer border ring.
  const border: Array<readonly [number, number, number]> = [];
  for (let x = 0; x < W; x += 2) border.push(px(x, 0), px(x, H - 1));
  for (let y = 0; y < H; y += 2) border.push(px(0, y), px(W - 1, y));
  const median = (k: 0 | 1 | 2) => border.map((p) => p[k]).sort((a, b) => a - b)[Math.floor(border.length / 2)]!;
  const bg = [median(0), median(1), median(2)] as const;

  // 2. Foreground mask: pixels clearly different from the background.
  const mask = new Uint8Array(W * H);
  const rowCount = new Uint32Array(H);
  const colCount = new Uint32Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = px(x, y);
      const d = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
      if (d > 60) {
        mask[y * W + x] = 1;
        rowCount[y]!++;
        colCount[x]!++;
      }
    }
  }

  // 3. Bounding box from row/column coverage (robust to specks of noise).
  const span = (counts: Uint32Array, other: number) => {
    const minCover = Math.max(2, other * 0.2);
    let a = -1;
    let b = -1;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i]! >= minCover) {
        if (a < 0) a = i;
        b = i;
      }
    }
    return a < 0 ? null : ([a, b] as const);
  };
  const ys = span(rowCount, W);
  const xs = span(colCount, H);
  const none: FrameAnalysis = { cardDetected: false, box: null, fill: 0, offsetX: 0, offsetY: 0, cutOff: false, glare: 0, sharpness: 0 };
  if (!ys || !xs) return none;
  const box = { x: xs[0], y: ys[0], w: xs[1] - xs[0] + 1, h: ys[1] - ys[0] + 1 };

  // 4. Is the box a solid, card-shaped object?
  let inside = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) inside += mask[y * W + x]!;
  const solidity = inside / (box.w * box.h);
  const aspect = Math.max(box.w, box.h) / Math.min(box.w, box.h);
  const edges = [box.x <= 1, box.y <= 1, box.x + box.w >= W - 1, box.y + box.h >= H - 1].filter(Boolean).length;
  const cardDetected = solidity > 0.6 && aspect >= THRESHOLDS.minAspect && aspect <= THRESHOLDS.maxAspect && box.w * box.h > W * H * 0.04;

  // 5. Glare and sharpness inside the card.
  let bright = 0;
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  // Inset 10% so the card's own outline against the table doesn't count as "sharp detail".
  const mx = Math.ceil(box.w * 0.1);
  const my = Math.ceil(box.h * 0.1);
  for (let y = Math.max(1, box.y + my); y < Math.min(H - 1, box.y + box.h - my); y++) {
    for (let x = Math.max(1, box.x + mx); x < Math.min(W - 1, box.x + box.w - mx); x++) {
      const [r, g, b] = px(x, y);
      const l = lum(r, g, b);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (l > 245 && sat < 18) bright++;
      const lap = 4 * l - lum(...px(x - 1, y)) - lum(...px(x + 1, y)) - lum(...px(x, y - 1)) - lum(...px(x, y + 1));
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  return {
    cardDetected,
    box,
    fill: (box.w * box.h) / (W * H),
    offsetX: (box.x + box.w / 2) / W - 0.5,
    offsetY: (box.y + box.h / 2) / H - 0.5,
    cutOff: edges >= 2,
    glare: n ? bright / n : 0,
    sharpness: n ? sumSq / n - mean * mean : 0,
  };
}

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter);
}
