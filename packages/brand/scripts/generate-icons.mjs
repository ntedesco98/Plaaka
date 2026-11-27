// Renders app icons, splash and favicons from the brand geometry.
// Usage: pnpm brand:icons   (requires `pnpm --filter @plaaka/brand build` first)
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { mark, toSvg, wordmark } from '../dist/index.js';
import { palette } from '../../tokens/dist/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const mobileAssets = resolve(root, 'apps/mobile/assets');
const webPublic = resolve(root, 'apps/web/public');
const brandOut = resolve(root, 'packages/brand/assets');

async function png(svg, size, file) {
  await mkdir(dirname(file), { recursive: true });
  await sharp(Buffer.from(svg), { density: 1200 }).resize(size, size).png().toFile(file);
  console.log('wrote', file.replace(root + '/', ''));
}

// Full-bleed icon: Limestone mark on Myrtle (iOS masks corners itself).
const icon = toSvg(mark, { color: palette.limestone, background: palette.myrtle, padding: 46 });
// Android adaptive icon: foreground must sit inside the 66% safe zone.
const adaptiveFg = toSvg(mark, { color: palette.limestone, padding: 150 });
const adaptiveMono = toSvg(mark, { color: '#FFFFFF', padding: 150 });
const adaptiveBg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${palette.myrtle}"/></svg>`;
const splash = toSvg(mark, { color: palette.myrtle, padding: 10 });

await png(icon, 1024, `${mobileAssets}/icon.png`);
await png(adaptiveFg, 1024, `${mobileAssets}/android-icon-foreground.png`);
await png(adaptiveMono, 1024, `${mobileAssets}/android-icon-monochrome.png`);
await png(adaptiveBg, 1024, `${mobileAssets}/android-icon-background.png`);
await png(splash, 512, `${mobileAssets}/splash-icon.png`);
await png(icon, 48, `${mobileAssets}/favicon.png`);

await png(icon, 180, `${webPublic}/apple-touch-icon.png`);
await png(icon, 192, `${webPublic}/icon-192.png`);
await png(icon, 512, `${webPublic}/icon-512.png`);
await mkdir(webPublic, { recursive: true });
await writeFile(`${webPublic}/icon.svg`, toSvg(mark, { color: palette.limestone, background: palette.myrtle, padding: 46 }));

await mkdir(brandOut, { recursive: true });
await writeFile(`${brandOut}/plaaka-wordmark-myrtle.svg`, toSvg(wordmark, { color: palette.myrtle, title: 'Plaaka' }));
await writeFile(`${brandOut}/plaaka-wordmark-limestone.svg`, toSvg(wordmark, { color: palette.limestone, title: 'Plaaka' }));
await writeFile(`${brandOut}/plaaka-mark.svg`, toSvg(mark, { color: palette.myrtle, title: 'Plaaka' }));
console.log('brand assets done');
