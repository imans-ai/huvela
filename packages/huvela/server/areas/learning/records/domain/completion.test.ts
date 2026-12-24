import { describe, expect, it } from 'vitest';
import { completion } from './completion';

const activities = [
  { key: 'classroom', kind: 'session_attendance', required: true },
  { key: 'practice', kind: 'practical_signoff', required: true },
  { key: 'reading', kind: 'link', required: false },
] as const;

describe('training completion', () => {
  it('requires every required activity and credits partial attendance by elapsed time', () => {
    const attendance = { scheduled: 120, attended: 90, minimum: 75 };
    expect(completion(activities, {}, attendance)).toBe('incomplete');
    expect(completion(activities, { practice: 'passed' }, attendance)).toBe('passed');
    expect(completion(activities, { practice: 'passed' }, { ...attendance, attended: 89 })).toBe('incomplete');
    expect(completion(activities, { practice: 'failed' }, attendance)).toBe('failed');
    expect(completion(activities, { practice: 'passed' }, { ...attendance, attended: 0 })).toBe('no_show');
  });
});
