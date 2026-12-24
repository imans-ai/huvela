import { describe, expect, it } from 'vitest';
import { allowedGroups, requiredGroups } from '../../../relationships/core/domain/movement-types';
import { resolveTraits } from '../../../relationships/core/domain/traits';
import {
  afterResolution, cancellationRefusal, changedGroups, correctionRefusal, isEditable, isProposable, isRetroactive, managerMayStart, requestTypeOf, staleGroups,
  transferMovesSomething,
} from './lifecycle';

const CORE = ['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line'].map(code => ({ code }));
const traits = resolveTraits('employee', {});

describe('the type table for the four types', () => {
  it('requires and allows the groups of the type table, counting only registered groups', () => {
    expect(requiredGroups('job_change', CORE, traits)).toEqual(['assignment']);
    expect(allowedGroups('job_change', CORE).sort()).toEqual(['assignment', 'contract_terms', 'cost_allocation', 'reporting_line', 'work_setting']);
    expect(requiredGroups('transfer', CORE, traits)).toEqual([]);
    expect(allowedGroups('transfer', CORE).sort()).toEqual(['assignment', 'cost_allocation', 'reporting_line', 'work_setting']);
    expect(requiredGroups('reporting_change', CORE, traits)).toEqual(['reporting_line']);
    expect(allowedGroups('reporting_change', CORE)).toEqual(['reporting_line']);
    expect(requiredGroups('contract_change', CORE, traits)).toEqual(['contract_terms']);
    expect(allowedGroups('contract_change', CORE).sort()).toEqual(['contract_terms', 'work_setting']);
    expect(allowedGroups('contract_change', [...CORE, { code: 'base_pay' }])).toContain('base_pay');
  });

  it('names who may start which type and the Request Type it is decided under', () => {
    expect(['job_change', 'transfer', 'reporting_change', 'contract_change', 'hire'].map(type => managerMayStart(type as never))).toEqual([true, true, true, false, false]);
    expect(isProposable('termination')).toBe(false);
    expect(isProposable('pay_change')).toBe(true);
    expect(requestTypeOf('transfer', false)).toBe('people.transfer');
    expect(requestTypeOf('transfer', true)).toBe('people.correction_movement');
  });

  it('requires a transfer to change the unit or the work setting', () => {
    const before = { assignment: { unitId: 'u1', jobId: 'j1' }, work_setting: { establishmentId: 'e1' } };
    expect(transferMovesSomething({ assignment: { unitId: 'u1', jobId: 'j2' } }, before)).toBe(false);
    expect(transferMovesSomething({ assignment: { unitId: 'u2', jobId: 'j1' } }, before)).toBe(true);
    expect(transferMovesSomething({ work_setting: { establishmentId: 'e2' } }, before)).toBe(true);
    expect(transferMovesSomething({ reporting_line: { mode: 'unit_head' } }, before)).toBe(false);
    expect(changedGroups({ assignment: { unitId: 'u1', jobId: 'j1' }, work_setting: { establishmentId: 'e2' } }, before)).toEqual(['work_setting']);
  });
});

describe('the lifecycle', () => {
  it('moves a Movement on when its case resolves', () => {
    expect(afterResolution({ resolution: 'approved', stale: false, waitingForAcceptance: false })).toBe('apply');
    expect(afterResolution({ resolution: 'approved', stale: false, waitingForAcceptance: true })).toBe('pending');
    expect(afterResolution({ resolution: 'approved', stale: true, waitingForAcceptance: true })).toBe('stale');
    expect(afterResolution({ resolution: 'rejected', stale: false, waitingForAcceptance: false })).toBe('rejected');
    expect(afterResolution({ resolution: 'returned', stale: false, waitingForAcceptance: false })).toBe('draft');
    for (const resolution of ['withdrawn', 'expired', 'cancelled'] as const) expect(afterResolution({ resolution, stale: false, waitingForAcceptance: false })).toBe('withdrawn');
    expect(isEditable('draft') && isEditable('stale')).toBe(true);
    expect(isEditable('pending') || isEditable('applied')).toBe(false);
  });

  it('finds staleness from the rows a Movement was based on', () => {
    expect(staleGroups({ assignment: 'r1', reporting_line: null }, { assignment: 'r1', reporting_line: null })).toEqual([]);
    expect(staleGroups({ assignment: 'r1', reporting_line: null }, { assignment: 'r2', reporting_line: 'r3' })).toEqual(['assignment', 'reporting_line']);
    expect(staleGroups({ assignment: 'r1' }, {})).toEqual(['assignment']);
  });

  it('cancels only applied Movements whose effective date is still ahead, never a hire', () => {
    const applied = { state: 'applied' as const, type: 'job_change' as const };
    expect(cancellationRefusal({ ...applied, effectiveDate: '2026-11-15' }, '2026-11-14')).toBeNull();
    expect(cancellationRefusal({ ...applied, effectiveDate: '2026-11-14' }, '2026-11-14')).toBe('already_effective');
    expect(cancellationRefusal({ ...applied, state: 'pending', effectiveDate: '2026-12-01' }, '2026-11-14')).toBe('not_applied');
    expect(cancellationRefusal({ ...applied, type: 'hire', effectiveDate: '2026-12-01' }, '2026-11-14')).toBe('cancel_the_relationship');
  });

  it('corrects an applied Movement in effect, keeping it, and never a Correction', () => {
    const applied = { state: 'applied' as const, correctsMovementId: null };
    expect(correctionRefusal({ ...applied, effectiveDate: '2026-11-14' }, '2026-11-14')).toBeNull();
    expect(correctionRefusal({ ...applied, effectiveDate: '2026-11-15' }, '2026-11-14')).toBe('cancel_instead');
    expect(correctionRefusal({ ...applied, correctsMovementId: 'm1', effectiveDate: '2026-10-01' }, '2026-11-14')).toBe('correct_the_original');
    expect(correctionRefusal({ ...applied, state: 'cancelled', effectiveDate: '2026-10-01' }, '2026-11-14')).toBe('not_applied');
    expect(isRetroactive('2026-11-13', '2026-11-14')).toBe(true);
    expect(isRetroactive('2026-11-14', '2026-11-14')).toBe(false);
  });
});
