import { describe, expect, it } from 'vitest';
import { ATTACHMENT_LIMITS, type UploadFacts, decideUpload, imagesWithoutAltText } from '../../../server/areas/intranet/publications/domain/attachments';
import { exifHasLocation, imageFacts, sniffKind } from '../../../server/areas/intranet/publications/domain/images';
import { jpeg, pdf, png, tiff, webp } from './images';

describe('imageFacts', () => {
  it('reads the size of PNG, JPEG and WebP images', () => {
    expect(imageFacts(png(640, 480))).toEqual({ type: 'png', width: 640, height: 480, location: false });
    expect(imageFacts(jpeg(1600, 1200))).toEqual({ type: 'jpeg', width: 1600, height: 1200, location: false });
    expect(imageFacts(webp(320, 240))).toEqual({ type: 'webp', width: 320, height: 240, location: false });
  });

  it('finds a GPS position in Exif or XMP, and not in Exif without one', () => {
    expect(imageFacts(png(10, 10, { gps: true }))?.location).toBe(true);
    expect(imageFacts(png(10, 10, { xmp: true }))?.location).toBe(true);
    expect(imageFacts(jpeg(10, 10, { gps: true }))?.location).toBe(true);
    expect(imageFacts(jpeg(10, 10, { gps: false }))?.location).toBe(false);
    expect(imageFacts(jpeg(10, 10, { xmp: true }))?.location).toBe(true);
    expect(imageFacts(webp(10, 10, { gps: true }))?.location).toBe(true);
    expect(exifHasLocation(tiff({ gps: false }))).toBe(false);
  });

  it('reads nothing from what is not an image, or an image without a size', () => {
    expect(sniffKind(pdf())).toBe('pdf');
    expect(imageFacts(pdf())).toBeNull();
    expect(sniffKind(new TextEncoder().encode('<html>'))).toBeNull();
    expect(imageFacts(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]))).toBeNull();
  });
});

describe('decideUpload', () => {
  const image = (width: number, height: number, location = false) => ({ type: 'webp' as const, width, height, location });
  const facts = (input: Partial<UploadFacts> = {}): UploadFacts => ({
    kind: 'jpeg',
    original: { ...image(1600, 1200), type: 'jpeg' },
    display: image(1280, 960),
    thumb: image(320, 240),
    altText: null,
    ...input,
  });

  it('takes an image with both renditions, and a PDF without any', () => {
    expect(decideUpload(facts())).toEqual({ kind: 'image', width: 1600, height: 1200 });
    expect(decideUpload({ kind: 'pdf', original: null, display: undefined, thumb: undefined, altText: null })).toEqual({ kind: 'file', width: null, height: null });
  });

  it('refuses an unsupported or unreadable upload, naming the part', () => {
    expect(decideUpload(facts({ kind: null }))).toEqual({ refused: 'unsupported_file', part: 'file' });
    expect(decideUpload(facts({ original: null }))).toEqual({ refused: 'image_unreadable', part: 'file' });
    expect(decideUpload(facts({ original: { ...image(9000, 100), type: 'jpeg' } }))).toEqual({ refused: 'image_too_large', part: 'file' });
    expect(decideUpload(facts({ original: { ...image(7000, 7000), type: 'jpeg' } }))).toEqual({ refused: 'image_too_large', part: 'file' });
    expect(decideUpload(facts({ original: { ...image(100, 100, true), type: 'jpeg' } }))).toEqual({ refused: 'location_metadata', part: 'file' });
    expect(decideUpload(facts({ thumb: undefined }))).toEqual({ refused: 'renditions_required', part: 'thumb' });
    expect(decideUpload(facts({ display: null }))).toEqual({ refused: 'image_unreadable', part: 'display' });
    expect(decideUpload(facts({ display: image(4000, 3000) }))).toEqual({ refused: 'rendition_too_large', part: 'display' });
    expect(decideUpload(facts({ thumb: image(100, 100, true) }))).toEqual({ refused: 'location_metadata', part: 'thumb' });
    expect(decideUpload({ kind: 'pdf', original: null, display: image(10, 10), thumb: undefined, altText: null })).toEqual({ refused: 'renditions_for_images', part: 'display' });
    expect(decideUpload(facts({ altText: 'x'.repeat(ATTACHMENT_LIMITS.altTextMax + 1) }))).toEqual({ refused: 'alt_text_too_long', part: 'altText' });
  });

  it('counts images without alternative text, never files', () => {
    expect(imagesWithoutAltText([{ kind: 'image', altText: null }, { kind: 'image', altText: 'Equipe na fábrica' }, { kind: 'file', altText: null }])).toBe(1);
  });
});
