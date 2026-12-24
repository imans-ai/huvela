import { describe, expect, it } from 'vitest';
import { HuvelaError } from './huvela-error';

describe('HuvelaError', () => {
  it('carries a stable code and the code\'s default copy key', () => {
    const error = new HuvelaError('not_found', { params: { kind: 'legal_entity' } });
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('not_found');
    expect(error.i18nKey).toBe('huvela.errors.not_found');
    expect(error.toJSON()).toEqual({ code: 'not_found', i18nKey: 'huvela.errors.not_found', params: { kind: 'legal_entity' } });
  });

  it('lets an area name the rule it reports', () => {
    const error = new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.time_off.errors.overlap', details: { other: 'x' } });
    expect(error.toJSON()).toEqual({ code: 'domain_rule_violated', i18nKey: 'huvela.time_off.errors.overlap', params: {}, details: { other: 'x' } });
  });

  it('refuses a code outside the closed list and a copy key outside Huvela', () => {
    expect(() => new HuvelaError('teapot' as never)).toThrow(TypeError);
    expect(() => new HuvelaError('invalid_input', { i18nKey: 'errors.bad' })).toThrow(TypeError);
  });

  it('is recognised by code', () => {
    const error = new HuvelaError('version_conflict');
    expect(HuvelaError.is(error)).toBe(true);
    expect(HuvelaError.is(error, 'version_conflict')).toBe(true);
    expect(HuvelaError.is(error, 'not_found')).toBe(false);
    expect(HuvelaError.is(new Error('x'))).toBe(false);
  });
});
