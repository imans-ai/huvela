import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type MemberLine, canMove, stagePlan, teamChange, teamProblem } from './model';

const id = (text: string) => text as Id;
const ana = id('person-ana');
const bia = id('person-bia');
const caio = id('person-caio');

const team = (...members: MemberLine[]) => members;
const recruiter = (personId: Id, lead = false): MemberLine => ({ personId, role: 'recruiter', lead });
const manager = (personId: Id): MemberLine => ({ personId, role: 'hiring_manager', lead: false });
const interviewer = (personId: Id): MemberLine => ({ personId, role: 'interviewer', lead: false });

describe('the hiring team', () => {
  it('needs a lead recruiter and a hiring manager, a Person once per role', () => {
    expect(teamProblem(team(recruiter(ana, true), manager(bia), interviewer(bia)))).toBeNull();
    expect(teamProblem(team(manager(bia)))).toBe('recruiter_required');
    expect(teamProblem(team(recruiter(ana), manager(bia)))).toBe('one_lead_required');
    expect(teamProblem(team(recruiter(ana, true), recruiter(caio, true), manager(bia)))).toBe('one_lead_required');
    expect(teamProblem(team(recruiter(ana, true)))).toBe('hiring_manager_required');
    expect(teamProblem(team(recruiter(ana, true), { personId: bia, role: 'hiring_manager', lead: true }))).toBe('lead_is_a_recruiter');
    expect(teamProblem(team(recruiter(ana, true), manager(bia), manager(bia)))).toBe('member_repeated');
  });

  it('ends the memberships left out, starts the new ones and moves the lead in place', () => {
    const current = [
      { id: id('m-1'), ...recruiter(ana, true) },
      { id: id('m-2'), ...manager(bia) },
      { id: id('m-3'), ...interviewer(caio) },
    ];
    expect(teamChange(current, team(recruiter(ana), recruiter(caio, true), manager(bia)))).toEqual({
      end: ['m-3'],
      start: [recruiter(caio, true)],
      relead: [{ id: 'm-1', lead: false }],
    });
  });
});

describe('the stages of a running Opening', () => {
  const current = [{ id: id('s-1'), kind: 'application' as const }, { id: id('s-2'), kind: 'interview' as const }, { id: id('s-3'), kind: 'offer' as const }];

  it('keeps, reorders and adds stages, and retires the ones left out', () => {
    expect(stagePlan(current, [{ id: id('s-1'), kind: 'application' }, { kind: 'screening' }, { id: id('s-3'), kind: 'offer' }])).toEqual({
      keep: [{ id: 's-1', index: 0 }, { id: 's-3', index: 2 }],
      add: [1],
      retire: ['s-2'],
    });
  });

  it('never changes a stage\'s kind and refuses an unknown stage', () => {
    expect(stagePlan(current, [{ id: id('s-1'), kind: 'screening' }])).toEqual({ refused: 'stage_kind_changed', index: 0 });
    expect(stagePlan(current, [{ id: id('s-9'), kind: 'application' }])).toEqual({ refused: 'stage_unknown', index: 0 });
    expect(stagePlan(current, [{ id: id('s-1'), kind: 'application' }, { id: id('s-1'), kind: 'application' }])).toEqual({ refused: 'stage_repeated', index: 1 });
  });
});

describe('the states of an Opening', () => {
  it('pauses and resumes while open, and ends closed or cancelled', () => {
    expect(canMove('open', 'paused')).toBe(true);
    expect(canMove('paused', 'open')).toBe(true);
    expect(canMove('paused', 'closed')).toBe(true);
    expect(canMove('closed', 'open')).toBe(false);
    expect(canMove('cancelled', 'paused')).toBe(false);
  });
});
