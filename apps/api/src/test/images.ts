import sharp from 'sharp';

/**
 * Synthetic card photos for tests: a card-shaped panel with printed text on a plain table
 * background, optionally carrying EXIF with GPS coordinates like a real phone photo.
 */
export async function cardPhoto(opts: { lines?: string[]; gps?: boolean; color?: string; width?: number; height?: number } = {}): Promise<Buffer> {
  const W = opts.width ?? 1400;
  const H = opts.height ?? 1400;
  const cw = Math.round(W * 0.45);
  const ch = Math.round(cw * 1.4);
  const x = Math.round((W - cw) / 2);
  const y = Math.round((H - ch) / 2);
  const text = (opts.lines ?? ['TEST CARD']).map((l, i) => `<text x="${x + 30}" y="${y + 80 + i * 56}" font-size="40" font-family="sans-serif" fill="#111">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="#2f6b3a"/>
    <rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="18" fill="${opts.color ?? '#f4efe4'}"/>
    ${text}
  </svg>`;
  let img = sharp(Buffer.from(svg)).jpeg({ quality: 90 });
  if (opts.gps) {
    img = img.withExif({
      IFD0: { Make: 'PhoneMaker', Model: 'Phone 99', DateTime: '2026:11:27 10:00:00' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '32/1 46/1 3600/100', GPSLongitudeRef: 'W', GPSLongitude: '96/1 47/1 4800/100' },
    });
  }
  return img.toBuffer();
}

/** Builds a multipart/form-data body for app.inject. */
export function multipart(parts: Array<{ name: string; filename?: string; contentType?: string; data: Buffer | string }>) {
  const boundary = `----plaaka${Math.floor(Date.now() / 1000)}`;
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const disp = p.filename ? `form-data; name="${p.name}"; filename="${p.filename}"` : `form-data; name="${p.name}"`;
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: ${disp}\r\nContent-Type: ${p.contentType ?? 'image/jpeg'}\r\n\r\n`));
    chunks.push(typeof p.data === 'string' ? Buffer.from(p.data) : p.data);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
