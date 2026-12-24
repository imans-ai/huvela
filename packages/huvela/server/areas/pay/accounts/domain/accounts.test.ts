/**
 * Payment Accounts as pure rules: the records-only schemes, masking, the recent change window, and
 * who may never decide a request.
 */
import { describe, expect, it } from 'vitest';
import { changedRecently, checkRecordsOnly, deciderRefusal, maskTail, validIban } from './accounts';

describe('the records-only schemes', () => {
  it('checks an IBAN with mod-97 and masks it', () => {
    expect(validIban('PT50 0002 0123 1234 5678 9015 4')).toBe(true);
    expect(validIban('PT50 0002 0123 1234 5678 9015 5')).toBe(false);
    const checked = checkRecordsOnly('iban', { iban: 'pt50 0002 0123 1234 5678 9015 4', bic: 'cgdiptpl' });
    expect(checked.issues).toEqual([]);
    expect(checked.details).toEqual({ iban: 'PT50000201231234567890154', bic: 'CGDIPTPL' });
    expect(checked.masked).toBe('IBAN •••• 0154');
  });

  it('refuses a malformed IBAN or BIC, a too-short reference and an unknown scheme, on the field', () => {
    expect(checkRecordsOnly('iban', { iban: 'XX00' }).issues.map(issue => issue.field.join('.'))).toEqual(['details.iban']);
    expect(checkRecordsOnly('iban', { iban: 'PT50000201231234567890154', bic: '12' }).issues.map(issue => issue.field.join('.'))).toEqual(['details.bic']);
    expect(checkRecordsOnly('free_reference', { reference: 'ab' }).issues.map(issue => issue.field.join('.'))).toEqual(['details.reference']);
    expect(checkRecordsOnly('swift', {}).issues.map(issue => issue.field.join('.'))).toEqual(['scheme']);
  });

  it('shows only the last characters', () => {
    expect(maskTail('12345678')).toBe('•••• 5678');
    expect(maskTail('12')).toBe('•••• 12');
  });
});

describe('a destination changed recently', () => {
  it('is one decided within the window before the payment date, both days counted', () => {
    expect(changedRecently({ decidedOn: '2026-11-25', paymentDate: '2026-12-05', windowDays: 10 })).toBe(true);
    expect(changedRecently({ decidedOn: '2026-11-24', paymentDate: '2026-12-05', windowDays: 10 })).toBe(false);
    expect(changedRecently({ decidedOn: '2026-12-06', paymentDate: '2026-12-05', windowDays: 10 })).toBe(false);
  });
});

describe('who decides', () => {
  const request = { workerPersonId: 'p-worker', requestedBy: 'u-hr', requesterPersonId: 'p-hr' };

  it('is never the worker nor the requester', () => {
    expect(deciderRefusal({ ...request, deciderPersonId: 'p-worker', deciderUserId: 'u-worker' })).toBe('own_account');
    expect(deciderRefusal({ ...request, deciderPersonId: 'p-hr', deciderUserId: 'u-other' })).toBe('own_request');
    expect(deciderRefusal({ ...request, deciderPersonId: null, deciderUserId: 'u-hr' })).toBe('own_request');
    expect(deciderRefusal({ ...request, deciderPersonId: 'p-approver', deciderUserId: 'u-approver' })).toBeNull();
  });
});
