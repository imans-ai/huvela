/**
 * The track of a Payroll Run: ten steps, each with its own state and the fact under it; the end is
 * never one green check, and a step Huvela holds no evidence for says so. Pure.
 */
import { describe, expect, it } from 'vitest';
import { RUN_STEPS, runTrack } from '../../app/areas/payroll/runs/stages';
import type { RunRow } from '../../app/areas/payroll/runs/types';

const t = (key: string) => key;

const run = (rest: Partial<RunRow> = {}) => ({
  state: 'open' as RunRow['state'],
  submittedAt: null,
  approvedAt: null,
  soleAuthority: false,
  handedOffAt: null,
  resultReceivedAt: null,
  resultAcceptedAt: null,
  publication: 'not_started' as RunRow['publication'],
  payment: 'unknown' as RunRow['payment'],
  paymentDeadline: null,
  paymentDate: '2026-11-05',
  changedSinceSubmission: [] as readonly string[],
  ...rest,
});

const states = (stages: ReturnType<typeof runTrack>) => Object.fromEntries(stages.map(stage => [stage.id, stage.state]));

describe('the run track', () => {
  it('has the ten steps in order, the Input Set current while the run is open, with its findings', () => {
    const stages = runTrack({ run: run(), findings: 2, today: '2026-11-01' }, t);
    expect(stages.map(stage => stage.id)).toEqual([...RUN_STEPS]);
    expect(stages[0]).toMatchObject({ state: 'current', findings: 2 });
    expect(stages.slice(1).every(stage => stage.state === 'waiting')).toBe(true);
  });

  it('waits for the approver in review, and shows a return when something moved since submission', () => {
    expect(states(runTrack({ run: run({ state: 'in_review', submittedAt: '2026-11-03T10:00:00.000Z' }), today: '2026-11-03' }, t))).toMatchObject({ inputs: 'done', submit: 'done', approve: 'current', lock: 'waiting' });
    expect(states(runTrack({ run: run({ state: 'in_review', changedSinceSubmission: ['mapping'] }), today: '2026-11-03' }, t)).submit).toBe('returned');
  });

  it('after approval: locked, the package rendering until it is ready, then waiting on the processor', () => {
    const approved = run({ state: 'approved', submittedAt: '2026-11-03T10:00:00.000Z', approvedAt: '2026-11-04T10:00:00.000Z' });
    expect(states(runTrack({ run: approved, packageReady: false, today: '2026-11-04' }, t))).toMatchObject({ approve: 'done', lock: 'done', package: 'current', processor: 'current' });
    const ready = runTrack({ run: approved, packageReady: true, today: '2026-11-04' }, t);
    expect(states(ready)).toMatchObject({ package: 'done', processor: 'current', result: 'waiting' });
    expect(ready.find(stage => stage.id === 'approve')?.actors).toEqual([{ name: 'huvela.payroll.runs.track.facts.approved', at: '2026-11-04T10:00:00.000Z' }]);
    expect(runTrack({ run: { ...approved, soleAuthority: true }, today: '2026-11-04' }, t).find(stage => stage.id === 'approve')?.actors?.[0]?.name).toBe('huvela.payroll.runs.track.facts.sole_authority');
  });

  it('never ends in one green check: publication and payment keep their own states, and an unproven payment stays open', () => {
    const accepted = run({ state: 'result_accepted', publication: 'complete', payment: 'unknown', approvedAt: 'x', handedOffAt: 'y', resultReceivedAt: 'z', resultAcceptedAt: 'w' });
    const stages = runTrack({ run: accepted, today: '2026-11-10' }, t);
    expect(states(stages)).toMatchObject({ accepted: 'done', publish: 'done', pay: 'current' });
    expect(stages.find(stage => stage.id === 'pay')).toMatchObject({ dueOn: '2026-11-05', overdue: true, actors: [{ name: 'huvela.payroll.runs.payment.unknown', at: null }] });
    expect(states(runTrack({ run: { ...accepted, state: 'closed', payment: 'waived' }, today: '2026-11-10' }, t)).pay).toBe('skipped');
  });

  it('says that what Huvela holds no evidence for is not recorded', () => {
    const handed = runTrack({ run: run({ state: 'handed_off', handedOffAt: '2026-11-05T10:00:00.000Z' }), today: '2026-11-05' }, t);
    expect(handed.find(stage => stage.id === 'result')?.actors?.[0]?.name).toBe('huvela.payroll.runs.track.facts.not_recorded');
    expect(states(handed)).toMatchObject({ processor: 'done', result: 'current' });
  });

  it('skips every step of a cancelled run', () => {
    expect(runTrack({ run: run({ state: 'cancelled' }), today: '2026-11-05' }, t).every(stage => stage.state === 'skipped')).toBe(true);
  });
});
