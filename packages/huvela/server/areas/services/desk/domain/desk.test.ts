import { describe, expect, it } from 'vitest';
import { checkDesk, isDeskProblem, onMemberList } from './desk';

const ID = '0f0c3d4e-1b2a-4c5d-8e9f-0a1b2c3d4e5f';
const OTHER = '1f0c3d4e-1b2a-4c5d-8e9f-0a1b2c3d4e5f';

describe('a Desk definition', () => {
  it('is cleaned: a trimmed name, profiles and members once each, no member list by default', () => {
    expect(checkDesk({ key: 'hr', name: '  Central   de RH ', profiles: ['hr_generalist', 'hr_generalist'] }))
      .toEqual({ key: 'hr', name: 'Central de RH', profiles: ['hr_generalist'], members: null, leads: [], fallback: false });
    expect(checkDesk({ key: 'er', name: 'Relações', profiles: ['hr_generalist'], members: [], leads: [] })).toMatchObject({ members: [] });
  });

  it('refuses a malformed key, no name, no profile, and the administrator profile', () => {
    const rule = (input: Parameters<typeof checkDesk>[0]) => {
      const checked = checkDesk(input);
      return isDeskProblem(checked) ? checked.rule : null;
    };
    expect(rule({ key: 'Payroll Desk', name: 'Folha', profiles: ['payroll_analyst'] })).toBe('desk_key');
    expect(rule({ key: 'payroll', name: ' ', profiles: ['payroll_analyst'] })).toBe('name_required');
    expect(rule({ key: 'payroll', name: 'Folha', profiles: [] })).toBe('profile_required');
    expect(rule({ key: 'payroll', name: 'Folha', profiles: ['administrator'] })).toBe('profile_never_agent');
    expect(rule({ key: 'payroll', name: 'Folha', profiles: ['payroll_analyst'], members: [ID], leads: [OTHER] })).toBe('lead_not_member');
  });

  it('reads the member list as the Desk’s half of the first key', () => {
    expect(onMemberList({ members: null }, ID)).toBe(true);
    expect(onMemberList({ members: [ID] }, ID)).toBe(true);
    expect(onMemberList({ members: [ID] }, OTHER)).toBe(false);
    expect(onMemberList({ members: [] }, ID)).toBe(false);
    expect(onMemberList({ members: null }, null)).toBe(true);
  });
});
