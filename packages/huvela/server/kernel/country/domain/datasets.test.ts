import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { type DatasetDefinition, checkDataset, contentHash, selectVersion } from './datasets';
import { canonicalJson, sha256Hex } from './hash';

const day = (text: string) => LocalDate.parse(text);

/** Two adjacent versions of a fictional yearly table, hashed as the files would carry them. */
function yearlyTable(): DatasetDefinition {
  const v2025 = { rate: '0.075', ceiling: '7786.02' };
  const v2026 = { rate: '0.080', ceiling: '8157.41' };
  return {
    key: 'example.yearly-table',
    versions: [
      {
        version: '2025.1', validFrom: '2025-01-01', validTo: '2025-12-31', publishedAt: '2024-12-20', coverageUntil: '2025-12-31',
        sources: [{ title: 'Fictional ordinance 1/2024' }], hash: contentHash(v2025), content: v2025,
      },
      {
        version: '2026.1', validFrom: '2026-01-01', validTo: null, publishedAt: '2025-12-19', coverageUntil: '2026-12-31',
        sources: [{ title: 'Fictional ordinance 1/2025' }], hash: contentHash(v2026), content: v2026,
      },
    ],
  };
}

describe('SHA-256 and canonical JSON', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))
      .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
    // Padding boundaries: 55 bytes fit one block, 56 need two.
    expect(sha256Hex('a'.repeat(55))).toBe('9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318');
    expect(sha256Hex('a'.repeat(56))).toBe('b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a');
    expect(sha256Hex('a'.repeat(64))).toBe('ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb');
    expect(sha256Hex('São Paulo')).toBe(sha256Hex('São Paulo'));
  });

  it('writes the same JSON whatever the key order, and refuses what JSON cannot carry', () => {
    expect(canonicalJson({ b: [1, { d: null, c: 'x' }], a: true })).toBe('{"a":true,"b":[1,{"c":"x","d":null}]}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/finite/);
    expect(() => canonicalJson({ a: undefined })).toThrow(/JSON/);
  });
});

describe('selecting a Statutory Dataset version by the date of the fact', () => {
  const table = checkDataset(yearlyTable());

  it('picks the version in force on the fact date, across adjacent versions', () => {
    expect(selectVersion(table, day('2025-06-30'))).toMatchObject({ status: 'found', version: { version: '2025.1' } });
    expect(selectVersion(table, day('2025-12-31'))).toMatchObject({ status: 'found', version: { version: '2025.1' } });
    expect(selectVersion(table, day('2026-01-01'))).toMatchObject({ status: 'found', version: { version: '2026.1' } });
    expect(selectVersion(table, day('2026-12-31'))).toMatchObject({ status: 'found', version: { version: '2026.1' } });
  });

  it('answers a stale dataset with the coverage date for a fact date beyond coverage', () => {
    expect(selectVersion(table, day('2027-01-01'))).toEqual({ status: 'stale_dataset', coverageUntil: '2026-12-31' });
  });

  it('answers unsupported before the first version and inside a gap', () => {
    expect(selectVersion(table, day('2024-12-31'))).toEqual({ status: 'unsupported', reason: 'before_first_version' });
    const withGap = checkDataset({
      ...yearlyTable(),
      versions: [{ ...yearlyTable().versions[0]!, validTo: '2025-06-30' }, yearlyTable().versions[1]!],
    });
    expect(selectVersion(withGap, day('2025-09-01'))).toEqual({ status: 'unsupported', reason: 'not_in_force' });
  });

  it('prefers the later publication when a correction covers the same dates', () => {
    const corrected = { rate: '0.081', ceiling: '8157.41' };
    const withCorrection = checkDataset({
      ...yearlyTable(),
      versions: [
        ...yearlyTable().versions,
        {
          version: '2026.2', validFrom: '2026-03-01', validTo: null, publishedAt: '2026-02-20', coverageUntil: '2026-12-31',
          sources: [{ title: 'Fictional ordinance 2/2026' }], hash: contentHash(corrected), content: corrected,
        },
      ],
    });
    expect(selectVersion(withCorrection, day('2026-02-28'))).toMatchObject({ status: 'found', version: { version: '2026.1' } });
    expect(selectVersion(withCorrection, day('2026-03-01'))).toMatchObject({ status: 'found', version: { version: '2026.2', content: corrected } });
  });
});

describe('checking a Statutory Dataset file', () => {
  it('fails a tampered file on its hash, naming the hash its content has', () => {
    const tampered = yearlyTable();
    const edited = { ...tampered.versions[1]!, content: { rate: '0.070', ceiling: '8157.41' } };
    expect(() => checkDataset({ ...tampered, versions: [tampered.versions[0]!, edited] }))
      .toThrow(/example\.yearly-table version 2026\.1.*sha256:[0-9a-f]{64}/);
  });

  it('refuses impossible dates, duplicate versions and two versions published together over the same dates', () => {
    const base = yearlyTable();
    const [first, second] = base.versions as [DatasetDefinition['versions'][number], DatasetDefinition['versions'][number]];
    expect(() => checkDataset({ ...base, versions: [{ ...first, validTo: '2024-01-01' }, second] })).toThrow(/validTo/);
    expect(() => checkDataset({ ...base, versions: [{ ...first, coverageUntil: '2024-06-01' }, second] })).toThrow(/coverageUntil/);
    expect(() => checkDataset({ ...base, versions: [first, { ...second, version: '2025.1' }] })).toThrow(/twice/);
    expect(() => checkDataset({ ...base, versions: [first, { ...second, validFrom: '2025-06-01', publishedAt: first.publishedAt }] })).toThrow(/published/);
    expect(() => checkDataset({ ...base, versions: [] })).toThrow(/no version/);
    expect(() => checkDataset({ ...base, key: 'Bad Key' })).toThrow(/key/);
    expect(() => checkDataset({ ...base, versions: [{ ...first, sources: [] }, second] })).toThrow(/source/);
  });
});
