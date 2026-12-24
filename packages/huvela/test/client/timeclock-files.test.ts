/** The files group's pure client helpers: a file's bytes to base64 and back, for a large file too. */
import { describe, expect, it } from 'vitest';
import { base64OfBytes, bytesOfBase64 } from '../../app/areas/timeclock/files/bytes';

describe('base64 of a file', () => {
  it('round-trips every byte value, in ISO 8859-1 as an AFD is', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    const text = base64OfBytes(bytes);
    expect(text).toBe(Buffer.from(bytes).toString('base64'));
    expect([...bytesOfBase64(text)]).toEqual([...bytes]);
  });

  it('handles a file larger than one chunk', () => {
    const bytes = Uint8Array.from({ length: 100_003 }, (_, index) => (index * 7) % 256);
    expect(base64OfBytes(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});
