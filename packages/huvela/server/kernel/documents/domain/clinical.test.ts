import { describe, expect, it } from 'vitest';
import { confirmable, flaggable, issuable, reviewAfterRejection, reviewAfterUpload } from './clinical';

describe('the clinical review', () => {
  it('waits for a review after the person\'s own occupational-health upload only', () => {
    expect(reviewAfterUpload({ dataClass: 'health_occupational', clinicalReview: null }, { byOwner: true })).toBe('pending');
    expect(reviewAfterUpload({ dataClass: 'health_occupational', clinicalReview: 'confirmed' }, { byOwner: true })).toBe('pending');
    expect(reviewAfterUpload({ dataClass: 'health_occupational', clinicalReview: null }, { byOwner: false })).toBeNull();
    expect(reviewAfterUpload({ dataClass: 'personal_identity', clinicalReview: null }, { byOwner: true })).toBeNull();
    expect(reviewAfterUpload({ dataClass: 'health_clinical', clinicalReview: 'flagged' }, { byOwner: true })).toBe('flagged');
  });

  it('blocks issuing while pending and ends with a rejection', () => {
    expect(issuable('pending')).toEqual({ refused: 'clinical_review_pending' });
    expect(issuable('confirmed')).toBeNull();
    expect(issuable(null)).toBeNull();
    expect(reviewAfterRejection('pending')).toBeNull();
    expect(reviewAfterRejection('flagged')).toBe('flagged');
  });

  it('flags anything not yet clinical and confirms only a pending review', () => {
    expect(flaggable({ dataClass: 'employment' })).toBeNull();
    expect(flaggable({ dataClass: 'health_clinical' })).toEqual({ refused: 'already_clinical' });
    expect(confirmable({ clinicalReview: 'pending' })).toBeNull();
    expect(confirmable({ clinicalReview: 'confirmed' })).toEqual({ refused: 'clinical_review_not_pending' });
    expect(confirmable({ clinicalReview: null })).toEqual({ refused: 'clinical_review_not_pending' });
  });
});
