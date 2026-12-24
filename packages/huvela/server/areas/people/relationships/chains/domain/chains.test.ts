import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import {
  NOT_COPIED, cancellationIssue, chainIssues, defaultRecognisedService, endedFrom, isEndedOn, isFormerWorker, isLeaving, lastDayOf, reinstatementIssue,
  terminationIssue, transferProposal, verdictFindings,
} from './chains';

const day = (text: string) => LocalDate.parse(text);
const confirmed = (end: string | null) => ({ recordState: 'confirmed' as const, start: day('2024-01-02'), end: end === null ? null : day(end) });
const predecessor = (end: string | null, legalEntityId = 'le-a') => ({
  personId: 'p', legalEntityId, kind: 'employee' as const, recordState: 'confirmed' as const, start: day('2020-03-01'), end: end === null ? null : day(end), recognisedServiceFrom: null,
});

describe('the status around the last day', () => {
  it('is active on the last day and ended from the day after', () => {
    expect(endedFrom(day('2026-11-30'))).toBe('2026-12-01');
    expect(lastDayOf(day('2026-12-01'))).toBe('2026-11-30');
    const subject = confirmed('2026-11-30');
    expect(isEndedOn(subject, day('2026-11-30'))).toBe(false);
    expect(isEndedOn(subject, day('2026-12-01'))).toBe(true);
  });

  it('refuses a termination of an ended, unconfirmed or not yet started relationship', () => {
    expect(terminationIssue(confirmed(null), day('2026-11-30'))).toBeNull();
    expect(terminationIssue(confirmed('2026-11-30'), day('2026-12-30'))).toBe('already_ended');
    expect(terminationIssue({ ...confirmed(null), recordState: 'draft' }, day('2026-11-30'))).toBe('not_confirmed');
    expect(terminationIssue(confirmed(null), day('2023-12-31'))).toBe('last_day_before_start');
  });

  it('reinstates only an end in effect; one ahead is cancelled instead', () => {
    expect(reinstatementIssue(confirmed('2026-11-01'), day('2026-11-14'))).toBeNull();
    expect(reinstatementIssue(confirmed('2026-11-14'), day('2026-11-14'))).toBe('termination_not_in_effect');
    expect(reinstatementIssue(confirmed(null), day('2026-11-14'))).toBe('not_ended');
    expect(cancellationIssue(day('2026-11-15'), day('2026-11-14'))).toBeNull();
    expect(cancellationIssue(day('2026-11-14'), day('2026-11-14'))).toBe('termination_in_effect');
  });

  it('marks leaving within the horizon and former workers when every relationship ended', () => {
    expect(isLeaving(day('2026-11-20'), day('2026-11-14'), 60)).toBe(true);
    expect(isLeaving(day('2027-02-20'), day('2026-11-14'), 60)).toBe(false);
    expect(isLeaving(null, day('2026-11-14'), 60)).toBe(false);
    expect(isFormerWorker([confirmed('2025-01-01'), confirmed('2026-01-01')], day('2026-11-14'))).toBe(true);
    expect(isFormerWorker([confirmed('2025-01-01'), confirmed(null)], day('2026-11-14'))).toBe(false);
    expect(isFormerWorker([], day('2026-11-14'))).toBe(false);
  });
});

describe('the rules every chain follows', () => {
  it('needs the predecessor ended before the successor starts', () => {
    expect(chainIssues('rehire', predecessor(null), { legalEntityId: 'le-a', kind: 'employee', start: day('2026-12-01') })).toEqual([{ severity: 'error', rule: 'predecessor_not_ended' }]);
    expect(chainIssues('rehire', predecessor('2026-12-01'), { legalEntityId: 'le-a', kind: 'employee', start: day('2026-12-01') }))
      .toContainEqual({ severity: 'error', rule: 'overlaps_predecessor' });
  });

  it('moves a group transfer to another Legal Entity and keeps a conversion in it', () => {
    expect(chainIssues('group_transfer', predecessor('2026-11-30'), { legalEntityId: 'le-b', kind: 'employee', start: day('2026-12-01') })).toEqual([]);
    expect(chainIssues('group_transfer', predecessor('2026-11-30'), { legalEntityId: 'le-a', kind: 'employee', start: day('2026-12-01') }))
      .toEqual([{ severity: 'error', rule: 'same_legal_entity' }]);
    expect(chainIssues('conversion', { ...predecessor('2026-11-30'), kind: 'intern' }, { legalEntityId: 'le-a', kind: 'employee', start: day('2026-12-01') })).toEqual([]);
    expect(chainIssues('conversion', predecessor('2026-11-30'), { legalEntityId: 'le-b', kind: 'employee', start: day('2026-12-05') }))
      .toEqual([{ severity: 'error', rule: 'conversion_other_entity' }, { severity: 'warning', rule: 'conversion_same_kind' }, { severity: 'warning', rule: 'gap_after_predecessor' }]);
    expect(chainIssues('rehire', predecessor('2026-11-30'), { legalEntityId: 'le-a', kind: 'employee', start: day('2026-12-01') }))
      .toEqual([{ severity: 'warning', rule: 'rehire_without_gap' }]);
  });

  it('carries recognised service for a transfer or a succession only', () => {
    expect(defaultRecognisedService('group_transfer', { start: day('2020-03-01'), recognisedServiceFrom: null })).toBe('2020-03-01');
    expect(defaultRecognisedService('succession', { start: day('2020-03-01'), recognisedServiceFrom: day('2018-01-01') })).toBe('2018-01-01');
    expect(defaultRecognisedService('rehire', { start: day('2020-03-01'), recognisedServiceFrom: null })).toBeNull();
    expect(defaultRecognisedService('conversion', { start: day('2020-03-01'), recognisedServiceFrom: null })).toBeNull();
  });

  it('surfaces the pack verdict unchanged', () => {
    const finding = { code: 'br.quarantine', labelKey: 'huvela.br.chain.quarantine', params: { days: 90 } };
    expect(verdictFindings({ verdict: 'block', findings: [finding], used: [] })).toEqual({ errors: [finding], warnings: [] });
    expect(verdictFindings({ verdict: 'warn', findings: [finding], used: [] })).toEqual({ errors: [], warnings: [finding] });
    expect(verdictFindings({ verdict: 'ok', findings: [], used: [] })).toEqual({ errors: [], warnings: [] });
  });
});

describe('the pre-fill of a transfer between Legal Entities', () => {
  const current = {
    status: { status: 'active' },
    assignment: { unitId: 'u-1', jobId: 'j-1' },
    contract_terms: {
      workerCategory: 'br.101', contractType: 'indefinite', contractSubtype: 'br.clt', plannedEnd: null, weeklyHours: '40', fullTimeEquivalent: '1',
      serviceDescription: null, extensions: [{ to: '2026-01-01' }], packData: { br: { esocial: 'x' } },
    },
  };

  it('takes the current facts as new values and copies no history', () => {
    const proposal = transferProposal({ current, overrides: {}, sameCountry: true });
    expect(proposal.copied.sort()).toEqual(['assignment', 'contract_terms']);
    expect(proposal.proposed.status).toBeUndefined();
    expect(NOT_COPIED).toContain('status');
    expect(proposal.proposed.contract_terms).toEqual({
      category: 'br.101', contractType: 'indefinite', contractSubtype: 'br.clt', plannedEnd: null, weeklyHours: '40', fullTimeEquivalent: '1', serviceDescription: null,
    });
    expect(JSON.stringify(proposal.proposed)).not.toContain('extensions');
    expect(JSON.stringify(proposal.proposed)).not.toContain('esocial');
  });

  it('drops the pack codes across countries and lets the caller replace a group whole', () => {
    const proposal = transferProposal({ current, overrides: { assignment: { unitId: 'u-2', jobId: 'j-2' } }, sameCountry: false });
    expect(proposal.copied).toEqual(['contract_terms']);
    expect(proposal.proposed.assignment).toEqual({ unitId: 'u-2', jobId: 'j-2' });
    expect(proposal.proposed.contract_terms).toMatchObject({ category: null, contractSubtype: null });
  });
});
