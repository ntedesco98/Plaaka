import sharp from 'sharp';
import { HttpError } from '../../lib/errors.js';

/** Upload limits (build prompt §14). */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_INPUT_PIXELS = 50_000_000;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);
const MAX_LONG_SIDE = 2400;
const THUMB_LONG_SIDE = 480;

export interface ProcessedImage {
  full: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  /** True when the border around the card was trimmed away. */
  cropped: boolean;
}

/**
 * Normalises an uploaded card photo:
 * 1. Checks the real file type from its bytes (never the filename or Content-Type) and size limits.
 * 2. Applies the camera's EXIF orientation, then drops ALL metadata: EXIF, GPS, XMP, IPTC and
 *    ICC profiles (build prompt §4). sharp writes no metadata unless asked to (withMetadata),
 *    and we never ask.
 * 3. Auto-crops a plain background around the card.
 * 4. Resizes, re-encodes as JPEG, and makes a thumbnail.
 */
export async function processCardImage(input: Buffer): Promise<ProcessedImage> {
  if (input.length === 0) throw new HttpError(400, 'empty_image', 'The photo is empty');
  if (input.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'image_too_large', 'Photos must be 15 MB or smaller');

  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new HttpError(415, 'unsupported_image', 'Upload a JPEG, PNG, WebP or HEIC photo');
  }
  if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
    throw new HttpError(415, 'unsupported_image', 'Upload a JPEG, PNG, WebP or HEIC photo');
  }
  if ((meta.width ?? 0) < 200 || (meta.height ?? 0) < 200) {
    throw new HttpError(422, 'image_too_small', 'The photo is too small. Move closer to the card and try again.');
  }

  // Orientation first, so cropping and dimensions are in display space.
  const oriented = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).rotate().toBuffer({ resolveWithObject: true });
  const { data: trimmedData, info: trimmedInfo } = await sharp(oriented.data)
    .trim({ threshold: 28 })
    .toBuffer({ resolveWithObject: true })
    .catch(() => oriented);

  // Only accept the crop if it kept a sensible card-sized region (avoid trimming into the card).
  const keptArea = (trimmedInfo.width * trimmedInfo.height) / (oriented.info.width * oriented.info.height);
  const aspect = Math.max(trimmedInfo.width, trimmedInfo.height) / Math.min(trimmedInfo.width, trimmedInfo.height);
  const useCrop = keptArea > 0.15 && keptArea < 0.98 && aspect > 1.15 && aspect < 1.9;
  const source = useCrop ? trimmedData : oriented.data;

  const full = await sharp(source)
    .resize({ width: MAX_LONG_SIDE, height: MAX_LONG_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const thumb = await sharp(full.data)
    .resize({ width: THUMB_LONG_SIDE, height: THUMB_LONG_SIDE, fit: 'inside' })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();

  return { full: full.data, thumb, width: full.info.width, height: full.info.height, cropped: useCrop };
}

/** Smaller copy for the vision model (long side ≤ 1568 px is what the model uses anyway). */
export async function forClassifier(full: Buffer): Promise<Buffer> {
  return sharp(full).resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}
