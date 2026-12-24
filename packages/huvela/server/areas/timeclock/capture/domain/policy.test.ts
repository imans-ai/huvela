/**
 * The Punch Policy rules, pure (ADR 0045): what a policy must carry, what a punch keeps of the
 * place, when evidence is disposed of, and the commitment the punch's hash covers.
 */
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import {
  DEFAULT_EVIDENCE_MONTHS, DEFAULT_POLICY, EVIDENCE_MONTHS_CEILING, EVIDENCE_MONTHS_FLOOR, type PolicyShape, commitmentText, disposeOn, placeOutcome, policyProblems,
} from './policy';

const policy = (over: Partial<PolicyShape> = {}): PolicyShape => ({ ...DEFAULT_POLICY, ...over });
const position = { latitude: -23.55, longitude: -46.63, accuracy: 20 };

describe('the defaults', () => {
  it('capture nothing, offer browser and phone punches, and are a valid policy', () => {
    expect(DEFAULT_POLICY).toMatchObject({ location: 'off', photo: 'off', noticeText: null, evidenceRetentionMonths: DEFAULT_EVIDENCE_MONTHS });
    expect(DEFAULT_POLICY.methods).toEqual(['web', 'mobile', 'import']);
    expect(policyProblems(DEFAULT_POLICY)).toEqual([]);
  });
});

describe('policyProblems', () => {
  it('asks for a notice whenever anything is captured', () => {
    expect(policyProblems(policy({ location: 'zone_only' }))).toEqual(['notice_required']);
    expect(policyProblems(policy({ location: 'zone_only', noticeText: '   ' }))).toEqual(['notice_required']);
    expect(policyProblems(policy({ location: 'zone_only', noticeText: 'Sua posição é comparada com as zonas.' }))).toEqual([]);
  });

  it('asks for a recorded impact assessment for coordinates or a photo, not for a zone result', () => {
    const noticed = { noticeText: 'Aviso' };
    expect(policyProblems(policy({ ...noticed, location: 'coordinates' }))).toEqual(['assessment_required']);
    expect(policyProblems(policy({ ...noticed, photo: 'kiosk' }))).toEqual(['assessment_required']);
    expect(policyProblems(policy({ ...noticed, location: 'coordinates', photo: 'kiosk', assessmentRecorded: true }))).toEqual([]);
  });

  it('keeps the retention between the floor and the ceiling, in whole months', () => {
    expect(policyProblems(policy({ evidenceRetentionMonths: EVIDENCE_MONTHS_FLOOR }))).toEqual([]);
    expect(policyProblems(policy({ evidenceRetentionMonths: EVIDENCE_MONTHS_CEILING }))).toEqual([]);
    expect(policyProblems(policy({ evidenceRetentionMonths: EVIDENCE_MONTHS_FLOOR - 1 }))).toEqual(['retention_out_of_bounds']);
    expect(policyProblems(policy({ evidenceRetentionMonths: EVIDENCE_MONTHS_CEILING + 1 }))).toEqual(['retention_out_of_bounds']);
    expect(policyProblems(policy({ evidenceRetentionMonths: 12.5 }))).toEqual(['retention_out_of_bounds']);
  });

  it('needs at least one method, and lists every problem', () => {
    expect(policyProblems(policy({ methods: [], location: 'coordinates', evidenceRetentionMonths: 1 }))).toEqual([
      'no_method', 'notice_required', 'assessment_required', 'retention_out_of_bounds',
    ]);
  });
});

describe('placeOutcome', () => {
  it('reads nothing when location is off, whatever the device sent', () => {
    expect(placeOutcome('off', position, 'inside')).toEqual({ zone: 'not_evaluated', keepCoordinates: null });
  });

  it('keeps only the zone result under zone_only, and says unknown without a position or a zone', () => {
    expect(placeOutcome('zone_only', position, 'outside')).toEqual({ zone: 'outside', keepCoordinates: null });
    expect(placeOutcome('zone_only', position, null)).toEqual({ zone: 'unknown', keepCoordinates: null });
    expect(placeOutcome('zone_only', null, 'inside')).toEqual({ zone: 'unknown', keepCoordinates: null });
  });

  it('keeps the position under coordinates, and never refuses for a missing one', () => {
    expect(placeOutcome('coordinates', position, 'inside')).toEqual({ zone: 'inside', keepCoordinates: position });
    expect(placeOutcome('coordinates', null, null)).toEqual({ zone: 'unknown', keepCoordinates: null });
  });
});

describe('disposeOn and the commitment', () => {
  it('counts the retention in calendar months from the punch\'s local date', () => {
    expect(disposeOn(LocalDate.parse('2026-01-31'), 12)).toBe('2027-01-31');
    expect(disposeOn(LocalDate.parse('2026-11-14'), 4)).toBe('2027-03-14');
  });

  it('is a text that changes with the salt and with every captured value', () => {
    const base = { salt: 'aa', position, photoDocumentId: null, ipAddress: '203.0.113.7' };
    const text = commitmentText(base);
    expect(text.split('\n')[0]).toBe('huvela-capture-evidence-v1');
    expect(commitmentText({ ...base, salt: 'bb' })).not.toBe(text);
    expect(commitmentText({ ...base, position: { ...position, latitude: -23.56 } })).not.toBe(text);
    expect(commitmentText({ ...base, ipAddress: null })).not.toBe(text);
    expect(commitmentText({ ...base, position: null })).toContain('\nnull\n');
  });
});
