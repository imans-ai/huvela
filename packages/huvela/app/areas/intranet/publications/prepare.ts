/**
 * What the browser does to a file before it is attached: an image is drawn again on a canvas into
 * its original, `display` and `thumb` renditions, which drops its metadata (the place a phone photo
 * was taken included) and bounds its pixels; a PDF is sent as it is. The server trusts none of it
 * and checks every file again.
 */
import { toBase64 } from '../../../kernel/documents';
import { ATTACHMENT_LIMITS, type PickedAttachment, type UploadedFile, attachmentKindOf, scaledSize } from './attachments';

export type PrepareRefusal = 'unsupported' | 'too_large' | 'unreadable';

async function encoded(bitmap: ImageBitmap, maxSide: number, name: string): Promise<{ file: UploadedFile; blob: Blob }> {
  const size = scaledSize(bitmap.width, bitmap.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  // A transparent PNG becomes a JPEG on white.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('image not encoded');
  return { file: { name, content: toBase64(new Uint8Array(await blob.arrayBuffer())) }, blob };
}

const stem = (name: string) => name.replace(/\.[^.]*$/, '') || 'imagem';

/** A chosen file made ready to send, or why it cannot be attached. */
export async function prepareAttachment(file: File): Promise<PickedAttachment | { readonly refused: PrepareRefusal }> {
  const kind = attachmentKindOf(file.type);
  if (kind === null) return { refused: 'unsupported' };
  const key = globalThis.crypto.randomUUID();
  if (kind === 'file') {
    if (file.size > ATTACHMENT_LIMITS.maxBytes) return { refused: 'too_large' };
    const content = toBase64(new Uint8Array(await file.arrayBuffer()));
    return { key, source: 'new', upload: { file: { name: file.name, content } }, kind, fileName: file.name, preview: null, altText: '' };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  }
  catch {
    return { refused: 'unreadable' };
  }
  try {
    const base = stem(file.name);
    const original = await encoded(bitmap, ATTACHMENT_LIMITS.originalSide, `${base}.jpg`);
    if (original.blob.size > ATTACHMENT_LIMITS.maxBytes) return { refused: 'too_large' };
    const display = await encoded(bitmap, ATTACHMENT_LIMITS.displaySide, `${base}-display.jpg`);
    const thumb = await encoded(bitmap, ATTACHMENT_LIMITS.thumbSide, `${base}-thumb.jpg`);
    return {
      key,
      source: 'new',
      upload: { file: original.file, display: display.file, thumb: thumb.file },
      kind,
      fileName: `${base}.jpg`,
      preview: URL.createObjectURL(thumb.blob),
      altText: '',
    };
  }
  catch {
    return { refused: 'unreadable' };
  }
  finally {
    bitmap.close();
  }
}
