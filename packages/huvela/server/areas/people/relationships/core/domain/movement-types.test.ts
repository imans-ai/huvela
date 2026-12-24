import { describe, expect, it } from 'vitest';
import { terminationFacts, unknownTerminationFact } from './movement-types';

describe('a termination\'s route facts', () => {
  it('keeps what the Offboarding Case gave', () => {
    expect(terminationFacts({ modality: 'early_term_break', initiator: 'trial_review', protection: 'review' }, 'dismissal_without_cause'))
      .toEqual({ modality: 'early_term_break', initiator: 'trial_review', protection: 'review' });
  });

  it('takes the Modality a starter reason names, and never reads a missing assessment as clear', () => {
    expect(terminationFacts({}, 'dismissal_without_cause')).toEqual({ modality: 'dismissal', initiator: null, protection: 'unknown' });
    expect(terminationFacts({ modality: null, protection: null }, 'resignation')).toEqual({ modality: 'resignation', initiator: null, protection: 'unknown' });
    expect(terminationFacts({}, 'group_transfer').modality).toBeNull();
    expect(terminationFacts({}, 'own_reason_code').modality).toBeNull();
    expect(terminationFacts({}, null).modality).toBeNull();
  });

  it('names the first value outside its list', () => {
    expect(unknownTerminationFact({ modality: 'dismissal', initiator: 'hr', protection: 'none' })).toBeNull();
    expect(unknownTerminationFact({})).toBeNull();
    expect(unknownTerminationFact({ modality: 'layoff' })).toBe('modality');
    expect(unknownTerminationFact({ initiator: 'union' })).toBe('initiator');
    expect(unknownTerminationFact({ protection: 'maybe' })).toBe('protection');
  });
});
