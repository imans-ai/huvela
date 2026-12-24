import { describe, expect, it } from 'vitest';
import {
  calendarFile, decisionStatus, deciderRole, kitDefinition, kitQuestions, outcomeCheck, rationaleRequired, roundReleased, scorecardSight,
} from './model';

describe('independence of scorecards', () => {
  it('shows an evaluator their own scorecard and the others only once theirs is in', () => {
    expect(scorecardSight({ role: 'interviewer', own: true, ownSubmitted: false, released: false })).toBe('content');
    expect(scorecardSight({ role: 'interviewer', own: false, ownSubmitted: false, released: false })).toBe('none');
    expect(scorecardSight({ role: 'interviewer', own: false, ownSubmitted: true, released: false })).toBe('content');
  });

  it('gives recruiters, the lead included, only who has submitted until the release, and the hiring manager nothing', () => {
    expect(scorecardSight({ role: 'recruiter', own: false, ownSubmitted: false, released: false })).toBe('status');
    expect(scorecardSight({ role: 'recruiter', own: false, ownSubmitted: false, released: true })).toBe('content');
    expect(scorecardSight({ role: 'hiring_manager', own: false, ownSubmitted: false, released: false })).toBe('none');
    expect(scorecardSight({ role: 'hiring_manager', own: false, ownSubmitted: false, released: true })).toBe('content');
    expect(scorecardSight({ role: 'interviewer', own: false, ownSubmitted: false, released: true })).toBe('none');
  });

  it('releases a round when closed or once every scorecard is in or waived', () => {
    expect(roundReleased('open', [])).toBe(false);
    expect(roundReleased('open', ['submitted', 'draft'])).toBe(false);
    expect(roundReleased('open', ['submitted', 'waived'])).toBe(true);
    expect(roundReleased('released', ['requested'])).toBe(true);
  });
});

describe('the decision right', () => {
  const at = (n: number) => `2026-11-1${n}T10:00:00.000Z`;

  it('names the capacity the actor decides in under each right', () => {
    expect(deciderRole('hiring_manager', { hiringManager: true, leadRecruiter: true })).toBe('hiring_manager');
    expect(deciderRole('hiring_manager', { hiringManager: false, leadRecruiter: true })).toBeNull();
    expect(deciderRole('lead_recruiter', { hiringManager: true, leadRecruiter: false })).toBeNull();
    expect(deciderRole('both', { hiringManager: false, leadRecruiter: true })).toBe('lead_recruiter');
  });

  it('takes the latest Decision of the holder, and with both a concurrence, the side awaited or a split', () => {
    expect(decisionStatus('hiring_manager', [])).toEqual({ state: 'pending' });
    expect(decisionStatus('hiring_manager', [
      { outcome: 'hold', decidedAs: 'hiring_manager', at: at(1) },
      { outcome: 'advance_to_offer', decidedAs: 'hiring_manager', at: at(2) },
      { outcome: 'reject', decidedAs: 'lead_recruiter', at: at(3) },
    ])).toEqual({ state: 'decided', outcome: 'advance_to_offer' });
    expect(decisionStatus('both', [{ outcome: 'advance_to_offer', decidedAs: 'hiring_manager', at: at(1) }])).toEqual({ state: 'awaiting_other', decidedAs: 'hiring_manager' });
    expect(decisionStatus('both', [{ outcome: 'advance_to_offer', decidedAs: 'hiring_manager', at: at(1) }, { outcome: 'reject', decidedAs: 'lead_recruiter', at: at(2) }])).toEqual({ state: 'split' });
    expect(decisionStatus('both', [{ outcome: 'reject', decidedAs: 'hiring_manager', at: at(1) }, { outcome: 'reject', decidedAs: 'lead_recruiter', at: at(2) }])).toEqual({ state: 'decided', outcome: 'reject' });
  });

  it('asks a rationale to advance or reject, not to hold', () => {
    expect(rationaleRequired('advance_to_offer')).toBe(true);
    expect(rationaleRequired('reject')).toBe(true);
    expect(rationaleRequired('hold')).toBe(false);
  });
});

describe('interviews', () => {
  it('records held or no-show once, after the start', () => {
    expect(outcomeCheck({ state: 'scheduled', started: false })).toEqual({ ok: false, rule: 'interview_not_started' });
    expect(outcomeCheck({ state: 'held', started: true })).toEqual({ ok: false, rule: 'interview_not_scheduled' });
    expect(outcomeCheck({ state: 'scheduled', started: true })).toEqual({ ok: true });
  });

  it('writes a calendar file with a stable UID, the sequence and a cancellation', () => {
    const facts = { uid: 'a@huvela', sequence: 2, startsAt: '2026-11-20T13:00:00.000Z', durationMinutes: 45, cancelled: false, summary: 'Entrevista, RH · VAG-2026-0001', location: 'Sala 2; bloco B', description: null, stamp: '2026-11-14T09:00:00.000Z' };
    const file = calendarFile(facts);
    expect(file).toContain('UID:a@huvela\r\n');
    expect(file).toContain('SEQUENCE:2\r\n');
    expect(file).toContain('DTSTART:20261120T130000Z\r\n');
    expect(file).toContain('DURATION:PT45M\r\n');
    expect(file).toContain('SUMMARY:Entrevista\\, RH · VAG-2026-0001\r\n');
    expect(file).toContain('LOCATION:Sala 2\\; bloco B\r\n');
    expect(file).toContain('METHOD:PUBLISH');
    const cancelled = calendarFile({ ...facts, cancelled: true, sequence: 3 });
    expect(cancelled).toContain('METHOD:CANCEL');
    expect(cancelled).toContain('STATUS:CANCELLED');
  });
});

describe('the Interview Kit', () => {
  it('keeps ids, numbers new questions, retires the ones left out and refuses a kind change', () => {
    const first = kitQuestions('Kit', [], [{ kind: 'rating', text: 'Segurança', anchors: '1: desconhece · 4: ensina' }, { kind: 'text', text: 'Exemplo' }]);
    if (!('questions' in first)) throw new Error('refused');
    expect(first.questions.map(item => item.id)).toEqual(['q_1', 'q_2']);
    const second = kitQuestions('Kit', first.questions, [{ id: 'q_1', kind: 'rating', text: 'Segurança no trabalho' }, { kind: 'rating', text: 'Trabalho em equipe' }]);
    if (!('questions' in second)) throw new Error('refused');
    expect(second.questions.map(item => [item.id, item.retired])).toEqual([['q_1', false], ['q_3', false], ['q_2', true]]);
    expect(kitQuestions('Kit', first.questions, [{ id: 'q_2', kind: 'rating', text: 'Exemplo' }])).toEqual({ rule: 'question_unknown', index: 0 });
    expect(kitQuestions('Kit', [], [{ kind: 'text', text: 'Só texto' }])).toEqual({ rule: 'kit_needs_a_rating' });
    expect(kitQuestions(' ', [], [{ kind: 'rating', text: 'x' }])).toEqual({ rule: 'kit_name_required' });
  });

  it('becomes a definition of 1-to-4 scales with "not observed", a required recommendation and no total', () => {
    const definition = kitDefinition({
      key: 'recruiting.kit_1',
      name: 'Operacional',
      guidance: 'Pergunte por exemplos.',
      locale: 'pt-br',
      questions: [
        { id: 'q_1', kind: 'rating', text: 'Segurança', anchors: '1 a 4', retired: false },
        { id: 'q_2', kind: 'text', text: 'Exemplo', anchors: null, retired: true },
      ],
    });
    expect(definition.items[0]).toMatchObject({ id: 'q_1', type: 'scale', scale: { min: 1, max: 4 }, allowNotApplicable: true, help: { 'pt-br': '1 a 4' } });
    expect(definition.items[1]).toMatchObject({ id: 'q_2', type: 'text', hidden: true, required: false });
    expect(definition.items.at(-2)).toMatchObject({ id: 'recommendation', type: 'single_choice' });
    expect(definition.items.at(-2)).not.toHaveProperty('required');
    expect(definition).toMatchObject({ description: { 'pt-br': 'Pergunte por exemplos.' } });
  });
});
