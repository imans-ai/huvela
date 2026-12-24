const SIZE = 128;
type Color = readonly [number, number, number];

function rgb(hex: number): Color {
  return [hex >>> 16, (hex >>> 8) & 255, hex & 255];
}

function shade(color: Color, amount: number): Color {
  return [Math.round(color[0] * amount), Math.round(color[1] * amount), Math.round(color[2] * amount)];
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  let crc = 0xFFFFFFFF;
  for (const byte of out.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0);
    }
  }
  out.writeUInt32BE((crc ^ 0xFFFFFFFF) >>> 0, out.length - 4);
  return out;
}

/** Original, fictional geometric portraits. A story key, never a name or an attribute, chooses the features. */
export function demoPortrait(seed: string, deflate: (bytes: Buffer) => Buffer): Buffer {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  }
  const hash = Array.from({ length: 9 }, () => {
    state = (state + 0x9E3779B9) | 0;
    let mixed = Math.imul(state ^ (state >>> 16), 0x21F0AAAD);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735A2D97);
    return (mixed ^ (mixed >>> 15)) & 255;
  });
  const pick = (index: number, colors: readonly number[]) => rgb(colors[hash[index]! % colors.length]!);
  const backdrop = pick(0, [0xCFE9DD, 0xF3DCC4, 0xCEDCF0, 0xE7D6EC, 0xF5D7DB, 0xEDDFAF, 0xC5E5E9, 0xDBE4BA]);
  const skin = pick(1, [0xF2C5A5, 0xD99672, 0xAE6E50, 0x824D38, 0x5E382F, 0xC28153, 0xEDAF82]);
  const hair = pick(2, [0x281F28, 0x4A2C28, 0x7B4430, 0xAB6A40, 0xD7A95D, 0x51515F, 0x252A35]);
  const shirt = pick(3, [0x254B69, 0x963E53, 0x395E53, 0x594C86, 0xA45435, 0x256E75, 0x424856, 0x3F693B]);
  const style = hash[4]! % 7;
  const glasses = hash[5]! % 5 === 0;
  const beard = hash[6]! % 6 === 0;
  const width = 24 + hash[7]! % 6;
  const eyes = 10 + hash[8]! % 4;
  const ink = rgb(0x29222D);
  const scan = SIZE * 3 + 1;
  const pixels = Buffer.alloc(scan * SIZE);

  function oval(cx: number, cy: number, rx: number, ry: number, color: Color) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(SIZE, cy + ry + 1); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(SIZE, cx + rx + 1); x++) {
        const distance = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const alpha = Math.max(0, Math.min(1, (1 - distance) * Math.min(rx, ry) / 1.7 + 0.5));
        const offset = y * scan + x * 3 + 1;
        for (let c = 0; c < 3; c++) {
          pixels[offset + c] = Math.round(color[c]! * alpha + pixels[offset + c]! * (1 - alpha));
        }
      }
    }
  }

  for (let y = 0; y < SIZE; y++) {
    const color = shade(backdrop, 1 - y / 1100);
    for (let x = 0; x < SIZE; x++) {
      pixels.set(color, y * scan + x * 3 + 1);
    }
  }
  oval(64, 59, 48, 48, backdrop);
  if (style === 1 || style === 4) oval(64, 66, width + 10, 46, hair);
  if (style === 5) oval(79, 31, 17, 17, hair);
  oval(64, 133, 53, 35, shirt);
  oval(64, 103, 18, 10, shade(shirt, 0.72));
  oval(64, 94, 12, 14, shade(skin, 0.86));
  oval(64 - width, 68, 6, 9, shade(skin, 0.91));
  oval(64 + width, 68, 6, 9, shade(skin, 0.91));
  oval(64, 63, width, 35, skin);
  if (style !== 6) {
    oval(64, 42, width + 2, style === 0 ? 14 : 19, hair);
    if (style === 2) {
      for (let i = 0; i < 7; i++) {
        oval(39 + i * 8, 37 - 7 * Math.sin(i * Math.PI / 6), 9, 10, hair);
      }
    }
    if (style === 3 || style === 5) {
      oval(style === 3 ? 52 : 75, 45, 19, 12, hair);
      oval(style === 3 ? 42 : 86, 52, 8, 15, hair);
    }
    if (style === 1 || style === 4) {
      oval(40, 55, 7, style === 1 ? 22 : 15, hair);
      oval(88, 55, 7, style === 1 ? 22 : 15, hair);
    }
  }
  if (beard) {
    oval(64, 84, 17, 14, hair);
    oval(64, 79, 10, 6, skin);
  }
  for (const x of [64 - eyes, 64 + eyes]) {
    oval(x, 60, 5, 1.4, shade(hair, 0.93));
    if (glasses) {
      oval(x, 66, 10, 7.5, ink);
      oval(x, 66, 8, 5.5, skin);
    }
    oval(x, 66, 2.5, 3, ink);
    oval(x - 0.6, 65, 0.8, 0.8, rgb(0xFFF4DB));
  }
  oval(65, 74, 3, 1.6, shade(skin, 0.78));
  oval(64, 83, 6, 2.1, shade(skin, 0.64));
  if (!beard) oval(64, 82, 5, 1.2, skin);

  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflate(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
