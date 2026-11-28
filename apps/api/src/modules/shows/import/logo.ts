import { createHash } from 'node:crypto';
import sharp from 'sharp';

/** Brand colours that all pass ≥4.5:1 against white text (see @plaaka/tokens contrast tests). */
const BACKGROUNDS = ['#2F4429', '#4E6B3A', '#2B2A27', '#2B5C8A', '#7A5200', '#5F5A50'];

function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(the|and|of|card|cards|show|sports?|collectibles?)$/i.test(w));
  const picked = (words.length ? words : name.split(/\s+/)).slice(0, 2);
  return picked.map((w) => w[0]!.toUpperCase()).join('') || 'P';
}

/** Generated placeholder (build prompt §6): initials on a deterministic brand colour. */
export async function placeholderLogo(name: string, size = 256): Promise<Buffer> {
  const bg = BACKGROUNDS[createHash('sha256').update(name).digest()[0]! % BACKGROUNDS.length];
  const text = initials(name).replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <rect width="${size}" height="${size}" rx="${size * 0.18}" fill="${bg}"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${size * 0.4}" fill="#FFFFFF">${text}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
