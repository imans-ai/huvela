import { describe, expect, it } from 'vitest';
import { clearanceOf, examReason, openStateOf, participantStateOf, reviewProblem, shapeValues, submitProblem } from './model';

describe('the state of an open Hiring Case', () => {
  it('collects while something is still asked of the hire', () => {
    expect(openStateOf({ sections: ['needed', 'submitted'], confirmationBlocked: true })).toBe('collecting');
    expect(openStateOf({ sections: ['returned', 'accepted'], confirmationBlocked: false })).toBe('collecting');
  });

  it('is in review once everything was sent, and ready when nothing blocks the confirmation', () => {
    expect(openStateOf({ sections: ['submitted', 'on_file'], confirmationBlocked: false })).toBe('in_review');
    expect(openStateOf({ sections: ['accepted', 'on_file'], confirmationBlocked: true })).toBe('in_review');
    expect(openStateOf({ sections: ['accepted', 'on_file'], confirmationBlocked: false })).toBe('ready');
  });
});

describe('sending and reviewing a section', () => {
  it('sends again what was returned, never what was accepted', () => {
    expect(submitProblem('returned')).toBeNull();
    expect(submitProblem('submitted')).toBeNull();
    expect(submitProblem('accepted')).toBe('section_accepted');
  });

  it('reviews what was sent, confirms what is on file, and returns only with a reason', () => {
    expect(reviewProblem('submitted', 'accept', null)).toBeNull();
    expect(reviewProblem('submitted', 'return', 'O CEP não confere.')).toBeNull();
    expect(reviewProblem('submitted', 'return', '  ')).toBe('return_reason_required');
    expect(reviewProblem('on_file', 'accept', null)).toBeNull();
    expect(reviewProblem('on_file', 'return', 'Desatualizado')).toBe('section_not_submitted');
    expect(reviewProblem('needed', 'accept', null)).toBe('section_not_submitted');
    expect(reviewProblem('accepted', 'accept', null)).toBe('section_accepted');
  });

  it('shows the hire four states', () => {
    expect(['needed', 'returned', 'submitted', 'accepted', 'on_file'].map(state => participantStateOf(state as never)))
      .toEqual(['your_action', 'your_action', 'under_review', 'accepted', 'accepted']);
  });
});

describe('Cleared to Start', () => {
  it('clears only when no reason stands, and never on an unknown exam', () => {
    expect(clearanceOf([])).toBe('cleared');
    expect(examReason('fit')).toBeNull();
    expect(examReason('not_required')).toBeNull();
    expect(examReason('unknown')).toMatchObject({ code: 'exam_unknown', topic: 'exam' });
    expect(clearanceOf([examReason('pending')!])).toBe('not_cleared');
  });
});

describe('the shape of a section as sent', () => {
  const fields = [
    { key: 'name', type: 'text', required: true },
    { key: 'email', type: 'email', required: false },
    { key: 'country', type: 'country', required: true },
    { key: 'relation', type: 'choice', required: false, options: ['parent', 'friend'] },
  ] as const;

  it('trims, reads empty text as nothing and upper-cases a country', () => {
    expect(shapeValues(fields, { name: ' Ana ', email: '', country: 'br' })).toEqual({ values: { name: 'Ana', email: null, country: 'BR', relation: null }, problem: null });
  });

  it('names the first problem', () => {
    expect(shapeValues(fields, { country: 'BR' }).problem).toEqual({ field: 'name', rule: 'field_required' });
    expect(shapeValues(fields, { name: 'Ana', country: 'BR', email: 'nope' }).problem).toEqual({ field: 'email', rule: 'field_shape' });
    expect(shapeValues(fields, { name: 'Ana', country: 'BR', relation: 'boss' }).problem).toEqual({ field: 'relation', rule: 'field_choice' });
    expect(shapeValues(fields, { name: 'Ana', country: 'BR', other: 'x' }).problem).toEqual({ field: 'other', rule: 'field_unknown' });
    expect(shapeValues(fields, { name: 7, country: 'BR' }).problem).toEqual({ field: 'name', rule: 'field_shape' });
  });
});
