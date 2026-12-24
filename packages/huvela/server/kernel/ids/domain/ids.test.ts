import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { Id, createSubjectKindRegistry, defineSubjectKind, deterministicId, newId, randomId } from '..';
import { sha1 } from './sha1';
import { uuidV5, uuidV7Generator, uuidV7Time, uuidVersion } from './uuid';

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

/** Deterministic "randomness" for generator tests: every byte is `fill`. */
const constant = (fill: number) => (count: number) => new Uint8Array(count).fill(fill);

describe('time-ordered ids (UUID v7)', () => {
  it('are version 7 UUIDs carrying the time they were made', () => {
    const next = uuidV7Generator(constant(0xab));
    const id = next(1_763_125_500_000);
    expect(uuidVersion(id)).toBe(7);
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
    expect(uuidV7Time(id)).toBe(1_763_125_500_000);
  });

  it('sort in creation order within and across milliseconds', () => {
    const next = uuidV7Generator(constant(0xff));
    const ids = [next(1000), next(1000), next(1000), next(1001), next(1001), next(2000)];
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('stay ordered when the clock steps back and when the counter overflows', () => {
    const next = uuidV7Generator(constant(0x00));
    const ids = [next(5000), next(4000), next(4999)];
    for (let index = 0; index < 5000; index++) ids.push(next(5000));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(uuidV7Time(ids.at(-1)!)).toBeGreaterThan(5000);
  });

  it('come out increasing from newId', () => {
    const ids = Array.from({ length: 200 }, () => newId());
    expect([...ids].sort()).toEqual(ids);
    expect(ids.every(id => Id.is(id) && uuidVersion(id) === 7)).toBe(true);
  });
});

describe('random ids (UUID v4)', () => {
  it('carry no time', () => {
    const id = randomId();
    expect(uuidVersion(id)).toBe(4);
    expect(randomId()).not.toBe(id);
  });
});

describe('deterministic ids (UUID v5)', () => {
  it('match the RFC example and the SHA-1 test vector', () => {
    expect(hex(sha1(new TextEncoder().encode('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(hex(sha1(new TextEncoder().encode('a'.repeat(1000))))).toBe('291e9a6c66994949b57ba5e650361e98fc36b1ba');
    expect(uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });

  it('are the same for the same namespace and key and differ otherwise', () => {
    const id = deterministicId('demo', 'person.ana');
    expect(deterministicId('demo', 'person.ana')).toBe(id);
    expect(deterministicId('demo', 'person.bruno')).not.toBe(id);
    expect(deterministicId('fixture', 'person.ana')).not.toBe(id);
    expect(uuidVersion(id)).toBe(5);
  });
});

describe('ids on the wire', () => {
  it('are read in any case and refused when malformed', () => {
    expect(Id.parse('2ED6657D-E927-568B-95E1-2665A8AEA6A2')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
    expect(() => Id.parse('42')).toThrow(HuvelaError);
    expect(Id.schema.safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('subject kinds', () => {
  it('are registered once by the module that owns the records', () => {
    const registry = createSubjectKindRegistry();
    const legalEntity = defineSubjectKind('legal_entity');
    registry.register(legalEntity, 'structure');
    registry.register(legalEntity, 'structure');
    expect(registry.parse('legal_entity')).toBe('legal_entity');
    expect(registry.ownerOf(legalEntity)).toBe('structure');
    expect(registry.list()).toEqual([{ kind: 'legal_entity', owner: 'structure' }]);
    expect(() => registry.register(legalEntity, 'documents')).toThrow(/structure/);
  });

  it('refuse a code that is not registered or not a code', () => {
    const registry = createSubjectKindRegistry();
    expect(registry.has('document')).toBe(false);
    expect(() => registry.parse('document')).toThrow(HuvelaError);
    for (const code of ['Document', 'legal-entity', '', '1st', 'a'.repeat(64)]) expect(() => defineSubjectKind(code), code).toThrow(TypeError);
  });
});
