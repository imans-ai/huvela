import { expect, it } from 'vitest';
import { evaluatePrerequisites } from './evaluation';

it('does not turn missing evidence into clearance or mask a known failure', () => {
  expect(evaluatePrerequisites(['met', 'met'])).toBe('cleared');
  expect(evaluatePrerequisites(['met', 'unknown'])).toBe('unknown');
  expect(evaluatePrerequisites(['met', 'pending'])).toBe('pending');
  expect(evaluatePrerequisites(['pending', 'unmet', 'unknown'])).toBe('not_cleared');
});
