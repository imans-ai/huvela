import { describe, expect, it } from 'vitest';
import { GENESIS_HASH, type StoredLink, checkContentHash, linkText, verifyLinks } from './chain';

/** A stand-in hash for pure tests: deterministic and sensitive to every character. */
const hashText = (text: string) => {
  let h = 0n;
  for (const char of text) h = (h * 131n + BigInt(char.codePointAt(0)!)) % (2n ** 255n);
  return h.toString(16).padStart(64, '0');
};

function chain(length: number): StoredLink[] {
  const links: StoredLink[] = [];
  let previousHash = GENESIS_HASH;
  for (let sequence = 1; sequence <= length; sequence += 1) {
    const link = { organizationId: 'org-a', sequence, source: 'audit.event', sourceId: `id-${sequence}`, contentHash: 'a'.repeat(64), previousHash };
    const stored = { ...link, hash: hashText(linkText(link)) };
    links.push(stored);
    previousHash = stored.hash;
  }
  return links;
}

describe('verifying links', () => {
  it('accepts an intact chain, from the start or from the middle', () => {
    const links = chain(5);
    expect(verifyLinks(links, { from: 1, previousHash: GENESIS_HASH, hashText })).toEqual({ valid: true, checked: 5 });
    expect(verifyLinks(links.slice(2), { from: 3, previousHash: links[1]!.hash, hashText })).toEqual({ valid: true, checked: 3 });
  });

  it('finds a changed content hash, a changed link and a missing entry', () => {
    const links = chain(5);
    const changed = links.map(link => (link.sequence === 3 ? { ...link, contentHash: 'b'.repeat(64) } : link));
    expect(verifyLinks(changed, { from: 1, previousHash: GENESIS_HASH, hashText })).toEqual({ valid: false, sequence: 3, problem: 'link_broken' });
    const relinked = links.map(link => (link.sequence === 4 ? { ...link, previousHash: GENESIS_HASH } : link));
    expect(verifyLinks(relinked, { from: 1, previousHash: GENESIS_HASH, hashText })).toEqual({ valid: false, sequence: 4, problem: 'link_broken' });
    const gap = links.filter(link => link.sequence !== 2);
    expect(verifyLinks(gap, { from: 1, previousHash: GENESIS_HASH, hashText })).toEqual({ valid: false, sequence: 2, problem: 'entry_missing' });
  });

  it('ties every link to its Organization', () => {
    const links = chain(2).map(link => ({ ...link, organizationId: 'org-b' }));
    expect(verifyLinks(links, { from: 1, previousHash: GENESIS_HASH, hashText })).toMatchObject({ valid: false, sequence: 1 });
  });
});

describe('a content hash', () => {
  it('is a lowercase hex SHA-256', () => {
    expect(checkContentHash('ab'.repeat(32))).toBe('ab'.repeat(32));
    expect(() => checkContentHash('AB'.repeat(32))).toThrow(TypeError);
    expect(() => checkContentHash('ab')).toThrow(TypeError);
  });
});
