export type Clearance = 'cleared' | 'not_cleared' | 'pending' | 'unknown';
export type PrerequisiteState = 'met' | 'unmet' | 'pending' | 'unknown';

export function evaluatePrerequisites(states: readonly PrerequisiteState[]): Clearance {
  if (states.includes('unmet')) return 'not_cleared';
  if (states.includes('pending')) return 'pending';
  if (states.includes('unknown')) return 'unknown';
  return 'cleared';
}
