/**
 * The pure helpers of the `relationships/external` client group: the answers a review form edits
 * and sends, the roles a kind's External Party must hold, and which kinds show a number.
 */
import { describe, expect, it } from 'vitest';
import { isNumberedKind } from '../../app/areas/people/relationships/core/types';
import { ROLES_FOR_KIND, answerDraft, answersPayload, isNonEmployeeKind } from '../../app/areas/people/relationships/external/types';

describe('the Classification Review form', () => {
  const questions = [{ code: 'works_continuously' }, { code: 'fixed_monthly_pay' }];

  it('starts from the review\'s answers, one entry per question', () => {
    expect(answerDraft(questions, { works_continuously: { answer: 'yes', note: 'Desde 2025' } })).toEqual({
      works_continuously: { answer: 'yes', note: 'Desde 2025' },
      fixed_monthly_pay: { answer: null, note: '' },
    });
  });

  it('sends only the questions that have an answer, with trimmed notes', () => {
    expect(answersPayload({ works_continuously: { answer: 'no', note: '  ' }, fixed_monthly_pay: { answer: null, note: 'x' } })).toEqual({
      works_continuously: { answer: 'no', note: null },
    });
  });
});

describe('the non-employee kinds on screen', () => {
  it('ask for the External Party roles the server checks', () => {
    expect(ROLES_FOR_KIND.external_worker).toEqual(['agency', 'provider']);
    expect(ROLES_FOR_KIND.contractor).toEqual(['contractor_company']);
  });

  it('never show a Registration Number', () => {
    expect(['contractor', 'external_worker'].every(isNonEmployeeKind)).toBe(true);
    expect(isNumberedKind('contractor')).toBe(false);
    expect(isNumberedKind('external_worker')).toBe(false);
    expect(isNumberedKind('employee')).toBe(true);
  });
});
