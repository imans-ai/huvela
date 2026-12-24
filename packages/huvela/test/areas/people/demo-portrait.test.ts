import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { demoPortrait } from '../../../server/areas/people/identity/personal-data/domain/demo-portrait';

describe('demo portrait', () => {
  it('makes a small deterministic RGB PNG with varied portraits', () => {
    const portrait = demoPortrait('person:first', deflateSync);
    expect(demoPortrait('person:first', deflateSync)).toEqual(portrait);
    expect(demoPortrait('person:second', deflateSync)).not.toEqual(portrait);
    expect(portrait.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(portrait.readUInt32BE(16)).toBe(128);
    expect(portrait.readUInt32BE(20)).toBe(128);
    expect(inflateSync(portrait.subarray(41, 41 + portrait.readUInt32BE(33)))).toHaveLength(128 * (1 + 128 * 3));
    expect(portrait.length).toBeLessThan(12000);
  });
});
