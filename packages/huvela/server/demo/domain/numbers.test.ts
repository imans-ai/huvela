import { describe, expect, it } from 'vitest';
import {
  cnpjOf, fictionalCnpj, fictionalCnpjRoot, fictionalCpf, fictionalNif, isValidCnpj, isValidCpf, isValidNif,
} from './numbers';

const keys = Array.from({ length: 200 }, (_, index) => `person:test-${index}`);

describe('the fictional identifier generator', () => {
  it('validates the published examples of each check-digit rule', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('52998224724')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    // The Receita Federal's worked example of an alphanumeric CNPJ: 12.ABC.345/01DE-35.
    expect(isValidCnpj('12ABC34501DE35')).toBe(true);
    expect(isValidCnpj('12ABC34501DE36')).toBe(false);
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(isValidNif('123456789')).toBe(true);
    expect(isValidNif('123456788')).toBe(false);
  });

  it('gives CPFs with valid check digits, stable per key', () => {
    for (const key of keys) {
      const cpf = fictionalCpf(key);
      expect(isValidCpf(cpf), `${key}: ${cpf}`).toBe(true);
      expect(fictionalCpf(key)).toBe(cpf);
    }
    expect(new Set(keys.map(key => fictionalCpf(key))).size).toBe(keys.length);
  });

  it('gives numeric and alphanumeric CNPJs with valid check digits, stable per key', () => {
    for (const key of keys) {
      const numeric = fictionalCnpj(key);
      const alphanumeric = fictionalCnpj(key, { alphanumeric: true });
      expect(numeric).toMatch(/^\d{8}0001\d{2}$/);
      expect(isValidCnpj(numeric)).toBe(true);
      expect(alphanumeric.slice(0, 8)).toMatch(/[A-Z]/);
      expect(isValidCnpj(alphanumeric)).toBe(true);
      expect(fictionalCnpj(key, { alphanumeric: true })).toBe(alphanumeric);
    }
  });

  it('gives an establishment the root of its Legal Entity with its own order', () => {
    const root = fictionalCnpjRoot('legal-entity:test');
    const branch = cnpjOf(root, 2);
    expect(branch.slice(0, 12)).toBe(`${root}0002`);
    expect(isValidCnpj(branch)).toBe(true);
    expect(fictionalCnpj('legal-entity:test', { order: 2 })).toBe(branch);
    expect(() => cnpjOf('short', 1)).toThrow(TypeError);
  });

  it('gives Portuguese NIFs for persons and companies', () => {
    for (const key of keys) {
      expect(fictionalNif(key, 'person')).toMatch(/^2\d{8}$/);
      expect(isValidNif(fictionalNif(key, 'person'))).toBe(true);
      expect(fictionalNif(key, 'company')).toMatch(/^5\d{8}$/);
      expect(isValidNif(fictionalNif(key, 'company'))).toBe(true);
    }
  });
});
