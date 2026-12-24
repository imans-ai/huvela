/**
 * The legal basis check of a deduction (CLT art. 462; not legal advice), the state of an
 * authorisation on a date, and the day an opposition takes effect.
 */
import { describe, expect, it } from 'vitest';
import { type ProposedAuthorisation, checkBasis, oppositionEffect, stateOn } from './basis';

const base: ProposedAuthorisation = {
  basis: 'law',
  evidenceDocumentId: null,
  clauseVersionId: null,
  reference: null,
  limitKind: 'none',
  limitAmount: null,
  limitRate: null,
  validFrom: '2026-01-01',
  validUntil: null,
};

const rules = (input: Partial<ProposedAuthorisation>) => checkBasis({ ...base, ...input }).map(issue => `${issue.field.join('.')}:${issue.labelKey.split('.').at(-1)}`);

describe('the legal basis of a deduction', () => {
  it('refuses a deduction with no basis, or one outside the closed list', () => {
    expect(rules({ basis: '' })).toEqual(['basis:basis_required']);
    expect(rules({ basis: 'consent' })).toEqual(['basis:basis_required']);
  });

  it('asks each basis for its own evidence: none for the law, the clause for a collective clause, a Document for the rest', () => {
    expect(rules({ basis: 'law' })).toEqual([]);
    expect(rules({ basis: 'collective_clause' })).toEqual(['clauseVersionId:clause_required']);
    expect(rules({ basis: 'collective_clause', clauseVersionId: 'v1' })).toEqual([]);
    expect(rules({ basis: 'plan_adhesion' })).toEqual(['evidenceDocumentId:evidence_required']);
    expect(rules({ basis: 'plan_adhesion', evidenceDocumentId: 'd1', clauseVersionId: 'v1' })).toEqual(['clauseVersionId:clause_not_for_basis']);
  });

  it('asks a court order and a government instruction for their reference', () => {
    expect(rules({ basis: 'court_order', evidenceDocumentId: 'd1' })).toEqual(['reference:reference_required']);
    expect(rules({ basis: 'court_order', evidenceDocumentId: 'd1', reference: 'Processo 1' })).toEqual([]);
    expect(rules({ basis: 'government_instruction', evidenceDocumentId: 'd1', reference: '  ' })).toEqual(['reference:reference_required']);
  });

  it('bounds the worker\'s own authorisation and a proven advance with a limit of the right shape', () => {
    expect(rules({ basis: 'individual_authorisation', evidenceDocumentId: 'd1' })).toEqual(['limitKind:limit_required']);
    expect(rules({ basis: 'individual_authorisation', evidenceDocumentId: 'd1', limitKind: 'rate', limitRate: '0.02' })).toEqual([]);
    expect(rules({ basis: 'individual_authorisation', evidenceDocumentId: 'd1', limitKind: 'rate', limitRate: '1.2' })).toEqual(['limitRate:limit_rate']);
    expect(rules({ basis: 'proven_advance', evidenceDocumentId: 'd1', limitKind: 'amount', limitAmount: '0' })).toEqual(['limitAmount:limit_amount']);
    expect(rules({ basis: 'proven_advance', evidenceDocumentId: 'd1', limitKind: 'amount', limitAmount: '800.00' })).toEqual([]);
  });

  it('refuses a validity that ends before it starts', () => {
    expect(rules({ validUntil: '2025-12-31' })).toEqual(['validUntil:validity']);
    expect(rules({ validUntil: '2026-01-01' })).toEqual(['validUntil:validity']);
  });
});

describe('the state on a date', () => {
  const row = { state: 'active' as const, validFrom: '2026-01-01', validUntil: '2027-01-01', endedOn: null };

  it('is active inside its validity, not yet before it and expired after it', () => {
    expect(stateOn(row, '2025-12-31')).toBe('not_yet');
    expect(stateOn(row, '2026-06-30')).toBe('active');
    expect(stateOn(row, '2027-01-01')).toBe('expired');
  });

  it('is revoked or opposed from the day it was ended, and active before that day', () => {
    expect(stateOn({ ...row, state: 'revoked', endedOn: '2026-05-01' }, '2026-04-30')).toBe('active');
    expect(stateOn({ ...row, state: 'revoked', endedOn: '2026-05-01' }, '2026-05-01')).toBe('revoked');
    expect(stateOn({ ...row, state: 'opposed', endedOn: '2026-03-10' }, '2026-03-10')).toBe('opposed');
  });
});

describe('an opposition', () => {
  it('takes effect from the day it was received, never before the authorisation started', () => {
    expect(oppositionEffect('2026-03-10', '2026-01-01')).toBe('2026-03-10');
    expect(oppositionEffect('2025-12-20', '2026-01-01')).toBe('2026-01-01');
  });
});
