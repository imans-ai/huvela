import { describe, expect, it } from 'vitest';
import { onlineCompletion, scoreQuiz } from './quiz';

describe('online training', () => {
  it('uses the exact pass mark without rounding the displayed score up to a pass', () => {
    const keys = ['a', 'b', 'c'].map(id => ({ id, correct: 'yes' }));
    expect(scoreQuiz(keys, { a: 'yes', b: 'yes', c: 'no' }, 67)).toMatchObject({ correct: 2, total: 3, passed: false });
    expect(scoreQuiz(keys, { a: 'yes', b: 'yes', c: 'no' }, 66)).toMatchObject({ passed: true });
    expect(scoreQuiz(keys.slice(0, 2), { a: 'yes', b: 'no' }, 50)).toMatchObject({ passed: true });
  });

  it('keeps a retryable failure open and never treats attendance as an online confirmation', () => {
    const quiz = { key: 'check', kind: 'quiz', required: true };
    const reading = { key: 'read', kind: 'text', required: true };
    expect(onlineCompletion([quiz, reading], { check: 'retry', read: 'completed' })).toBe('incomplete');
    expect(onlineCompletion([quiz, reading], { check: 'passed' })).toBe('incomplete');
    expect(onlineCompletion([quiz, reading], { check: 'passed', read: 'completed' })).toBe('passed');
    expect(onlineCompletion([quiz, reading], { check: 'failed', read: 'completed' })).toBe('failed');
    expect(onlineCompletion([{ key: 'class', kind: 'session_attendance', required: true }], {})).toBe('incomplete');
  });
});
