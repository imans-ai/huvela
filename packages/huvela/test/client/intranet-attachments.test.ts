/**
 * The attachment picker's pure client logic: what a chosen file becomes, the sizes an image is
 * re-encoded to, the order of the list, and what a save sends (alternative text on images only,
 * current attachments kept by their Document).
 */
import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS, type AttachmentView, type PickedAttachment, attachmentInputs, attachmentKindOf, keptAttachments, moved, scaledSize, sizeLabel,
} from '../../app/areas/intranet/publications/attachments';

const view = (input: Partial<AttachmentView> = {}): AttachmentView => ({
  id: 'attachment-1',
  documentId: 'document-1',
  kind: 'image',
  fileName: 'extintor.jpg',
  mediaType: 'image/jpeg',
  sizeBytes: 120_000,
  width: 1600,
  height: 1200,
  altText: 'Extintor ao lado da prensa',
  image: { url: 'https://files.example.test/thumb', expiresAt: '2026-11-16T13:02:00.000Z', disposition: 'inline' },
  ...input,
});

describe('attachmentKindOf', () => {
  it('takes JPEG, PNG and WebP images and PDF files only', () => {
    expect(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'image/gif', 'text/html'].map(attachmentKindOf)).toEqual(['image', 'image', 'image', 'file', null, null]);
  });
});

describe('scaledSize', () => {
  it('bounds the longer side and never enlarges', () => {
    expect(scaledSize(4000, 3000, ATTACHMENT_LIMITS.displaySide)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(1080, 1920, ATTACHMENT_LIMITS.thumbSide)).toEqual({ width: 270, height: 480 });
    expect(scaledSize(300, 200, ATTACHMENT_LIMITS.thumbSide)).toEqual({ width: 300, height: 200 });
  });
});

describe('what a save sends', () => {
  it('keeps current attachments by their Document and sends new ones with their renditions', () => {
    const kept = keptAttachments([view(), view({ id: 'attachment-2', documentId: 'document-2', kind: 'file', fileName: 'manual.pdf', mediaType: 'application/pdf', altText: null, image: null })]);
    expect(kept.map(item => [item.documentId, item.preview, item.altText])).toEqual([['document-1', 'https://files.example.test/thumb', 'Extintor ao lado da prensa'], ['document-2', null, '']]);
    const upload: PickedAttachment = {
      key: 'new-1',
      source: 'new',
      upload: { file: { name: 'saida.jpg', content: 'AAAA' }, display: { name: 'saida-display.jpg', content: 'BBBB' }, thumb: { name: 'saida-thumb.jpg', content: 'CCCC' } },
      kind: 'image',
      fileName: 'saida.jpg',
      preview: null,
      altText: '  Placa de saída de emergência  ',
    };
    const fileAlt = { ...kept[1]!, altText: 'ignored' };
    expect(attachmentInputs([upload, kept[0]!, fileAlt])).toEqual([
      { ...upload.upload, altText: 'Placa de saída de emergência' },
      { documentId: 'document-1', altText: 'Extintor ao lado da prensa' },
      { documentId: 'document-2', altText: null },
    ]);
  });

  it('moves one item up or down, and nothing past either end', () => {
    expect(moved(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
  });

  it('says a file size in kB or MB', () => {
    expect(sizeLabel(120_000, 'pt-BR')).toBe('117 kB');
    expect(sizeLabel(2.5 * 1024 * 1024, 'en')).toBe('2.5 MB');
  });
});
