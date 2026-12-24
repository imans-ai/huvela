import { describe, expect, it } from 'vitest';
import { TimeZone } from '../../time';
import { resolveJurisdictions, resolveTimeZone } from './context';

const saoPaulo = TimeZone.parse('America/Sao_Paulo');
const manaus = TimeZone.parse('America/Manaus');
const lisbon = TimeZone.parse('Europe/Lisbon');

describe('the time zone of an employment context', () => {
  it('is the Work Location\'s when it has one', () => {
    expect(resolveTimeZone({ legalEntity: saoPaulo, establishment: manaus, workLocation: lisbon }))
      .toEqual({ zone: lisbon, source: 'work_location', fallback: false });
  });

  it('is the Establishment\'s when the Work Location has none or there is no Work Location', () => {
    expect(resolveTimeZone({ legalEntity: saoPaulo, establishment: manaus, workLocation: null }))
      .toEqual({ zone: manaus, source: 'establishment', fallback: false });
    expect(resolveTimeZone({ legalEntity: saoPaulo, establishment: manaus, workLocation: 'none' }))
      .toEqual({ zone: manaus, source: 'establishment', fallback: false });
  });

  it('is the Legal Entity\'s when neither place has one', () => {
    expect(resolveTimeZone({ legalEntity: saoPaulo, establishment: null, workLocation: null }))
      .toEqual({ zone: saoPaulo, source: 'legal_entity', fallback: false });
  });

  it('falls back to the Legal Entity\'s, flagged, when the work setting is unknown', () => {
    expect(resolveTimeZone({ legalEntity: saoPaulo, establishment: 'unknown', workLocation: 'unknown' }))
      .toEqual({ zone: saoPaulo, source: 'legal_entity', fallback: true });
  });
});

describe('the jurisdictions of an employment context', () => {
  const amazonas = { country: 'BR', subdivision: 'AM', municipalityCode: '1302603' };
  const office = { country: 'BR', subdivision: 'SP', municipalityCode: '3550308' };

  it('gives each record\'s own, and the place of work is the Work Location\'s', () => {
    expect(resolveJurisdictions({ legalEntity: { country: 'BR' }, establishment: amazonas, workLocation: office })).toEqual({
      legalEntity: { country: 'BR', subdivision: null, municipalityCode: null },
      establishment: amazonas,
      workLocation: office,
      placeOfWork: office,
    });
  });

  it('takes the place of work from the Establishment when the Work Location has no jurisdiction or there is none', () => {
    expect(resolveJurisdictions({ legalEntity: { country: 'BR' }, establishment: amazonas, workLocation: null }).placeOfWork).toEqual(amazonas);
    expect(resolveJurisdictions({ legalEntity: { country: 'BR' }, establishment: amazonas, workLocation: 'none' })).toMatchObject({
      workLocation: 'none',
      placeOfWork: amazonas,
    });
  });

  it('says the place of work is unknown when the work setting is, and never guesses it from the Legal Entity', () => {
    expect(resolveJurisdictions({ legalEntity: { country: 'PT' }, establishment: 'unknown', workLocation: 'unknown' })).toEqual({
      legalEntity: { country: 'PT', subdivision: null, municipalityCode: null },
      establishment: 'unknown',
      workLocation: 'unknown',
      placeOfWork: 'unknown',
    });
  });
});
