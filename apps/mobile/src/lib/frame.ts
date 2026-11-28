import type { Frame } from '@plaaka/card-vision';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';

/** Analysis width: small enough to analyse in a few ms on the JS thread. */
export const SAMPLE_WIDTH = 160;

function base64ToBytes(b64: string): Uint8Array {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Downscales a preview snapshot and decodes it to RGBA for @plaaka/card-vision. */
export async function sampleFrame(uri: string): Promise<Frame> {
  const ctx = ImageManipulator.manipulate(uri).resize({ width: SAMPLE_WIDTH });
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ base64: true, format: SaveFormat.JPEG, compress: 0.7 });
  const img = decode(base64ToBytes(out.base64!), { useTArray: true, formatAsRGBA: true });
  return { width: img.width, height: img.height, data: img.data };
}
