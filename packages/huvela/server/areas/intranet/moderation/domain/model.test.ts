import { describe, expect, it } from 'vitest';
import { Instant } from '../../../../kernel/time';
import {
  appealRefusal, decisionRefusal, effectOf, normaliseText, restrictionBars, restrictionEnd, retentionField, safeguardsApply, thresholdReached, wordListMatches,
} from './model';

const parties = { authorPersonId: 'author', reporterPersonIds: ['r1', 'r2'], linePersonIds: ['boss'], removerPersonId: 'mod1' };

describe('the report threshold', () => {
  it('takes three distinct reporters', () => {
    expect(thresholdReached({ reporterUnits: ['a', 'b'], spansSeveralUnits: true })).toBe(false);
    expect(thresholdReached({ reporterUnits: ['a', 'b', 'c'], spansSeveralUnits: true })).toBe(true);
  });

  it('refuses three reporters of one unit when the Space spans several, but not in a one-unit Space', () => {
    expect(thresholdReached({ reporterUnits: ['a', 'a', 'a'], spansSeveralUnits: true })).toBe(false);
    expect(thresholdReached({ reporterUnits: ['a', 'a', 'a'], spansSeveralUnits: false })).toBe(true);
    expect(thresholdReached({ reporterUnits: ['a', 'a', null], spansSeveralUnits: true })).toBe(true);
  });

  it('never applies to official announcements or a Representatives\' Board', () => {
    expect(safeguardsApply({ publicationKind: 'post', spaceKind: 'rule_bound' })).toBe(true);
    expect(safeguardsApply({ publicationKind: 'announcement', spaceKind: 'company' })).toBe(false);
    expect(safeguardsApply({ publicationKind: 'post', spaceKind: 'representatives_board' })).toBe(false);
  });
});

describe('decisions and the appeal', () => {
  it('takes first outcomes on an open case and appeal outcomes on an appealed one', () => {
    expect(decisionRefusal({ state: 'open', outcome: 'dismiss', reason: null, decider: 'mod1', parties })).toBeNull();
    expect(decisionRefusal({ state: 'open', outcome: 'uphold', reason: 'x', decider: 'mod1', parties })).toBe('outcome_not_for_stage');
    expect(decisionRefusal({ state: 'appealed', outcome: 'remove', reason: 'x', decider: 'mod2', parties })).toBe('outcome_not_for_stage');
    expect(decisionRefusal({ state: 'closed', outcome: 'dismiss', reason: null, decider: 'mod1', parties })).toBe('case_closed');
  });

  it('asks a reason for a removal, a hiding and every appeal decision', () => {
    expect(decisionRefusal({ state: 'open', outcome: 'remove', reason: ' ', decider: 'mod1', parties })).toBe('reason_required');
    expect(decisionRefusal({ state: 'appealed', outcome: 'reverse', reason: null, decider: 'mod2', parties })).toBe('reason_required');
  });

  it('keeps the parties out, and on appeal the remover and the line too', () => {
    expect(decisionRefusal({ state: 'open', outcome: 'dismiss', reason: null, decider: 'author', parties })).toBe('party_to_case');
    expect(decisionRefusal({ state: 'open', outcome: 'dismiss', reason: null, decider: 'r2', parties })).toBe('party_to_case');
    expect(decisionRefusal({ state: 'open', outcome: 'dismiss', reason: null, decider: 'boss', parties })).toBeNull();
    expect(decisionRefusal({ state: 'appealed', outcome: 'uphold', reason: 'x', decider: 'mod1', parties })).toBe('appeal_decider_excluded');
    expect(decisionRefusal({ state: 'appealed', outcome: 'uphold', reason: 'x', decider: 'boss', parties })).toBe('appeal_decider_excluded');
    expect(decisionRefusal({ state: 'appealed', outcome: 'uphold', reason: 'x', decider: 'mod2', parties })).toBeNull();
  });

  it('lets the author appeal once, after a removal', () => {
    expect(appealRefusal({ state: 'decided', outcome: 'remove', appealedBefore: false, isAuthor: true })).toBeNull();
    expect(appealRefusal({ state: 'decided', outcome: 'remove', appealedBefore: false, isAuthor: false })).toBe('not_author');
    expect(appealRefusal({ state: 'decided', outcome: 'dismiss', appealedBefore: false, isAuthor: true })).toBe('not_appealable');
    expect(appealRefusal({ state: 'closed', outcome: 'uphold', appealedBefore: true, isAuthor: true })).toBe('already_appealed');
  });

  it('maps each outcome to the target state and the case state', () => {
    expect(effectOf('dismiss')).toEqual({ moderation: 'clear', lockComments: false, state: 'decided' });
    expect(effectOf('hide')).toEqual({ moderation: 'hidden_under_review', lockComments: false, state: 'open' });
    expect(effectOf('lock_comments')).toEqual({ moderation: null, lockComments: true, state: 'decided' });
    expect(effectOf('reverse')).toEqual({ moderation: 'clear', lockComments: false, state: 'closed' });
  });

  it('keeps a case 12 months, 2 years or 5 years', () => {
    expect(retentionField({ outcome: 'dismiss', appealed: false, restricted: false, handedOver: false })).toBe('dismissed');
    expect(retentionField({ outcome: 'remove', appealed: false, restricted: false, handedOver: false })).toBe('upheld');
    expect(retentionField({ outcome: 'remove', appealed: true, restricted: false, handedOver: false })).toBe('escalated');
    expect(retentionField({ outcome: 'hide', appealed: false, restricted: false, handedOver: false })).toBeNull();
  });
});

describe('the Publishing Restriction', () => {
  const now = Instant.parse('2026-11-16T12:00:00Z');

  it('lasts from 1 to 30 days', () => {
    expect(restrictionEnd(now, 0)).toBeNull();
    expect(restrictionEnd(now, 31)).toBeNull();
    expect(restrictionEnd(now, 7)).toBe(Instant.parse('2026-11-23T12:00:00Z'));
  });

  it('bars only while active and inside its days', () => {
    const row = { state: 'active' as const, startsAt: now, endsAt: Instant.parse('2026-11-23T12:00:00Z') };
    expect(restrictionBars(row, Instant.parse('2026-11-20T00:00:00Z'))).toBe(true);
    expect(restrictionBars(row, Instant.parse('2026-11-23T12:00:00Z'))).toBe(false);
    expect(restrictionBars({ ...row, state: 'proposed' }, Instant.parse('2026-11-20T00:00:00Z'))).toBe(false);
  });
});

describe('the word list', () => {
  it('matches whole words and phrases without case or accents', () => {
    expect(normaliseText('  Ação   RÁPIDA! ')).toBe('acao rapida');
    expect(wordListMatches('Que palavra feia, viu?', ['feia'])).toEqual(['feia']);
    expect(wordListMatches('Uma ideia feiosa', ['feia'])).toEqual([]);
    expect(wordListMatches('isso é uma ação ruim demais', ['acao ruim'])).toEqual(['acao ruim']);
  });
});
