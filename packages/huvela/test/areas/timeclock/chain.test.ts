/**
 * The Recorder Journal's chain, pure: the canonical text of a record, the hash that links it to the
 * previous one, and the verification of a run of links.
 */
import { describe, expect, it } from 'vitest';
import { CHAIN_FORMAT, type CanonicalRecord, JOURNAL_GENESIS, type StoredLink, canonicalText, verifyLinks } from '../../../server/areas/timeclock/journal/domain/chain';
import { sha256Hex } from '../../../server/areas/timeclock/journal/hash';

const record: CanonicalRecord = {
  organizationId: 'org-1',
  recorderId: 'recorder-1',
  sequence: 7,
  kind: 'punch',
  recordedAt: '2026-11-14T12:00:02.000Z',
  fields: { collector: 'web', annotations: ['status_not_active', 'clock_skew'], online: true, offsetSeconds: -10800, deviceId: null },
};

describe('the canonical text', () => {
  it('starts with the format tag, names the record, sorts the fields and ends with the previous hash', () => {
    expect(canonicalText(record, JOURNAL_GENESIS).split('\n')).toEqual([
      CHAIN_FORMAT,
      'org-1',
      'recorder-1',
      '7',
      'punch',
      '2026-11-14T12:00:02.000Z',
      'annotations=["clock_skew","status_not_active"]',
      'collector="web"',
      'deviceId=null',
      'offsetSeconds=-10800',
      'online=true',
      `prev=${JOURNAL_GENESIS}`,
    ]);
  });

  it('does not depend on the order fields are given in, and reads an absent field as null', () => {
    const shuffled: CanonicalRecord = { ...record, fields: { online: true, deviceId: undefined, offsetSeconds: -10800, collector: 'web', annotations: ['clock_skew', 'status_not_active'] } };
    expect(canonicalText(shuffled, 'abc')).toBe(canonicalText(record, 'abc'));
  });

  it('changes with the previous hash, the sequence and any field', () => {
    const base = sha256Hex(canonicalText(record, JOURNAL_GENESIS));
    expect(sha256Hex(canonicalText(record, 'f'.repeat(64)))).not.toBe(base);
    expect(sha256Hex(canonicalText({ ...record, sequence: 8 }, JOURNAL_GENESIS))).not.toBe(base);
    expect(sha256Hex(canonicalText({ ...record, fields: { ...record.fields, collector: 'mobile' } }, JOURNAL_GENESIS))).not.toBe(base);
  });
});

/** A run of `count` links from genesis, as the append would store them. */
function run(count: number): StoredLink[] {
  const links: StoredLink[] = [];
  let previous = JOURNAL_GENESIS;
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const hash = sha256Hex(canonicalText({ ...record, sequence }, previous));
    links.push({ sequence, prevHash: previous, hash, recomputed: hash });
    previous = hash;
  }
  return links;
}

describe('verifyLinks', () => {
  it('accepts a gapless run and names its head', () => {
    const links = run(4);
    expect(verifyLinks(links)).toEqual({ valid: true, checked: 4, head: { sequence: 4, hash: links[3]!.hash } });
    expect(verifyLinks([])).toEqual({ valid: true, checked: 0, head: null });
  });

  it('finds a missing number', () => {
    const links = run(4);
    links.splice(2, 1);
    expect(verifyLinks(links)).toEqual({ valid: false, sequence: 3, problem: 'gap' });
  });

  it('finds a link that does not continue the previous hash', () => {
    const links = run(3);
    links[2] = { ...links[2]!, prevHash: 'e'.repeat(64) };
    expect(verifyLinks(links)).toEqual({ valid: false, sequence: 3, problem: 'broken_link' });
  });

  it('finds a payload that no longer gives its hash, and accepts a tombstone by its link alone', () => {
    const links = run(3);
    links[1] = { ...links[1]!, recomputed: 'd'.repeat(64) };
    expect(verifyLinks(links)).toEqual({ valid: false, sequence: 2, problem: 'altered' });
    links[1] = { ...links[1]!, recomputed: null };
    expect(verifyLinks(links)).toMatchObject({ valid: true, checked: 3 });
  });

  it('can start after a known link', () => {
    const links = run(5);
    expect(verifyLinks(links.slice(2), 3, links[1]!.hash)).toMatchObject({ valid: true, checked: 3 });
    expect(verifyLinks(links.slice(2), 3, JOURNAL_GENESIS)).toEqual({ valid: false, sequence: 3, problem: 'broken_link' });
  });
});
