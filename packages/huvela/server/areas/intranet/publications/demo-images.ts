/**
 * Flat illustrations for the intranet's demo ("Demo data": illustrations only, never photographs,
 * faces, logos or children), drawn here as PNG files of a few shapes, with the `display` and
 * `thumb` renditions a browser would have made. Imported by the demo seeds only.
 */
import { deflateSync } from 'node:zlib';
import type { AttachmentInput } from './attachments';

type Colour = readonly [number, number, number];

type Shape
  = | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly colour: Colour }
    | { readonly kind: 'circle'; readonly x: number; readonly y: number; readonly r: number; readonly colour: Colour };

/** A scene on a 16 × 9 grid, scaled to any size. */
export interface Scene {
  readonly background: Colour;
  readonly shapes: readonly Shape[];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xFF]! ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.byteLength);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.byteLength, crc32(out.subarray(4, 8 + data.byteLength)));
  return out;
}

/** The scene as a PNG of `width` × `height` pixels. */
export function drawPng(scene: Scene, width: number, height: number): Uint8Array {
  const unit = width / 16;
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const gx = x / unit;
      const gy = y / unit;
      let colour = scene.background;
      for (const shape of scene.shapes) {
        const inside = shape.kind === 'rect'
          ? gx >= shape.x && gx < shape.x + shape.w && gy >= shape.y && gy < shape.y + shape.h
          : ((gx - shape.x) ** 2) + ((gy - shape.y) ** 2) <= shape.r ** 2;
        if (inside) colour = shape.colour;
      }
      raw.set(colour, row + 1 + (x * 3));
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    chunk('IEND', new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** An illustration as an attachment a save takes: the original, its display image and its thumbnail. */
export function illustration(name: string, scene: Scene, altText: string | null): AttachmentInput {
  return {
    file: { name: `${name}.png`, content: base64(drawPng(scene, 960, 540)) },
    display: { name: `${name}-display.png`, content: base64(drawPng(scene, 640, 360)) },
    thumb: { name: `${name}-thumb.png`, content: base64(drawPng(scene, 320, 180)) },
    altText,
  };
}

const SKY: Colour = [205, 228, 240];
const FLOOR: Colour = [120, 128, 140];
const YELLOW: Colour = [242, 190, 40];
const DARK: Colour = [45, 52, 64];
const GREEN: Colour = [96, 160, 104];
const ORANGE: Colour = [230, 126, 60];
const BLUE: Colour = [60, 110, 180];
const WHITE: Colour = [248, 248, 244];

/** The scenes of the demo. */
export const SCENES = {
  /** Fictional figures at a family visit; no photographs of real people. */
  familyVisit: {
    background: SKY,
    shapes: [
      { kind: 'rect', x: 0, y: 6.8, w: 16, h: 2.2, colour: GREEN },
      { kind: 'circle', x: 6, y: 3.1, r: 0.8, colour: ORANGE },
      { kind: 'rect', x: 5.2, y: 4, w: 1.6, h: 2.8, colour: BLUE },
      { kind: 'circle', x: 9, y: 4.5, r: 0.6, colour: ORANGE },
      { kind: 'rect', x: 8.4, y: 5.2, w: 1.2, h: 1.6, colour: YELLOW },
    ],
  },
  /** A forklift beside shelves in a warehouse. */
  forklift: {
    background: SKY,
    shapes: [
      { kind: 'rect', x: 0, y: 6.5, w: 16, h: 2.5, colour: FLOOR },
      { kind: 'rect', x: 10, y: 1.5, w: 5, h: 5, colour: ORANGE },
      { kind: 'rect', x: 10, y: 3.4, w: 5, h: 0.3, colour: DARK },
      { kind: 'rect', x: 3, y: 3.5, w: 4, h: 2.5, colour: YELLOW },
      { kind: 'rect', x: 7, y: 1.5, w: 0.4, h: 4.5, colour: DARK },
      { kind: 'rect', x: 7.4, y: 5.4, w: 1.6, h: 0.3, colour: DARK },
      { kind: 'circle', x: 4, y: 6.3, r: 0.7, colour: DARK },
      { kind: 'circle', x: 6.2, y: 6.3, r: 0.7, colour: DARK },
    ],
  },
  /** Ear protectors on a hook by the line. */
  earProtection: {
    background: [230, 236, 244],
    shapes: [
      { kind: 'rect', x: 7.6, y: 1, w: 0.8, h: 2.4, colour: DARK },
      { kind: 'circle', x: 8, y: 4.8, r: 2.6, colour: BLUE },
      { kind: 'circle', x: 8, y: 4.8, r: 2.1, colour: [230, 236, 244] },
      { kind: 'rect', x: 5, y: 4.8, w: 6, h: 3, colour: [230, 236, 244] },
      { kind: 'circle', x: 5.6, y: 5.6, r: 1.2, colour: YELLOW },
      { kind: 'circle', x: 10.4, y: 5.6, r: 1.2, colour: YELLOW },
    ],
  },
  /** Loaded trucks at a dock. */
  dock: {
    background: SKY,
    shapes: [
      { kind: 'rect', x: 0, y: 6.8, w: 16, h: 2.2, colour: FLOOR },
      { kind: 'rect', x: 1, y: 3, w: 6, h: 3.6, colour: WHITE },
      { kind: 'rect', x: 7, y: 4.2, w: 1.8, h: 2.4, colour: BLUE },
      { kind: 'rect', x: 9.5, y: 3, w: 5.5, h: 3.6, colour: GREEN },
      { kind: 'circle', x: 2.5, y: 6.8, r: 0.6, colour: DARK },
      { kind: 'circle', x: 7.6, y: 6.8, r: 0.6, colour: DARK },
      { kind: 'circle', x: 11, y: 6.8, r: 0.6, colour: DARK },
    ],
  },
  /** A warehouse front with a new door. */
  warehouse: {
    background: [214, 232, 246],
    shapes: [
      { kind: 'rect', x: 0, y: 7, w: 16, h: 2, colour: GREEN },
      { kind: 'rect', x: 2, y: 2.5, w: 12, h: 4.5, colour: WHITE },
      { kind: 'rect', x: 2, y: 2, w: 12, h: 0.6, colour: ORANGE },
      { kind: 'rect', x: 6.5, y: 4, w: 3, h: 3, colour: DARK },
      { kind: 'circle', x: 14, y: 1.2, r: 0.8, colour: YELLOW },
    ],
  },
} as const satisfies Record<string, Scene>;
