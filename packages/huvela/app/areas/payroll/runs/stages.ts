/**
 * The track of a Payroll Run (the board's and the run page's `StageTrack`): the ten steps of a run,
 * each with its own state and the responsibility fact under it: who prepared, approved, processed,
 * transmitted or paid, or "not recorded in Huvela". The end of the track is never one green check:
 * publication and payment are facts of their own, and a step Huvela has no evidence for stays
 * `waiting` with that line. Pure; the page supplies the copy.
 */
import type { Stage, StageState } from '../../../kernel/visual';
import type { RunRow } from './types';

export const RUN_STEPS = ['inputs', 'submit', 'approve', 'lock', 'package', 'processor', 'result', 'accepted', 'publish', 'pay'] as const;
export type RunStep = (typeof RUN_STEPS)[number];

/** What a step's line says, as copy keys and values the page turns into words. */
export interface StepFact {
  readonly key: string;
  readonly at?: string | null;
}

export interface RunTrackInput {
  readonly run: Pick<RunRow, 'state' | 'submittedAt' | 'approvedAt' | 'soleAuthority' | 'handedOffAt' | 'resultReceivedAt' | 'resultAcceptedAt' | 'publication' | 'payment' | 'paymentDeadline' | 'paymentDate' | 'changedSinceSubmission'>;
  /** Findings of the current set, when known: shown on the Input Set step. */
  readonly findings?: number | null;
  /** Whether the package of the revision is rendered (the lock and package steps). */
  readonly packageReady?: boolean;
  readonly today: string;
}

const ORDER: Readonly<Record<RunRow['state'], number>> = {
  open: 0,
  in_review: 2,
  approved: 5,
  handed_off: 6,
  result_received: 7,
  result_accepted: 8,
  closed: 10,
  cancelled: -1,
};

/** The state of each step and the fact under it. Labels are copy keys (`huvela.payroll.runs.track.steps.<step>`). */
export function runTrack(input: RunTrackInput, t: (key: string, values?: Record<string, unknown>) => string): Stage[] {
  const { run } = input;
  const reached = ORDER[run.state];
  const stateOf = (index: number, step: RunStep): StageState => {
    if (run.state === 'cancelled') return 'skipped';
    if (step === 'publish') return run.publication === 'complete' ? 'done' : run.publication === 'waived' ? 'skipped' : reached >= 8 ? 'current' : 'waiting';
    if (step === 'pay') return run.payment === 'confirmed' ? 'done' : run.payment === 'waived' ? 'skipped' : reached >= 8 ? 'current' : 'waiting';
    if (step === 'package' && run.state === 'approved') return input.packageReady ? 'done' : 'current';
    if (step === 'submit' && run.state === 'in_review' && run.changedSinceSubmission.length > 0) return 'returned';
    if (index < reached) return 'done';
    if (index === reached) return 'current';
    return 'waiting';
  };
  const fact = (step: RunStep): string => {
    switch (step) {
      case 'inputs': return t('huvela.payroll.runs.track.facts.prepared');
      case 'submit': return run.submittedAt ? t('huvela.payroll.runs.track.facts.submitted') : t('huvela.payroll.runs.track.facts.not_yet');
      case 'approve':
        if (!run.approvedAt) return t('huvela.payroll.runs.track.facts.not_yet');
        return run.soleAuthority ? t('huvela.payroll.runs.track.facts.sole_authority') : t('huvela.payroll.runs.track.facts.approved');
      case 'lock': return run.approvedAt ? t('huvela.payroll.runs.track.facts.locked') : t('huvela.payroll.runs.track.facts.not_yet');
      case 'package': return input.packageReady ? t('huvela.payroll.runs.track.facts.package_ready') : t('huvela.payroll.runs.track.facts.not_yet');
      case 'processor': return run.handedOffAt ? t('huvela.payroll.runs.track.facts.handed_off') : t('huvela.payroll.runs.track.facts.not_yet');
      case 'result': return run.resultReceivedAt ? t('huvela.payroll.runs.track.facts.result_received') : t('huvela.payroll.runs.track.facts.not_recorded');
      case 'accepted': return run.resultAcceptedAt ? t('huvela.payroll.runs.track.facts.result_accepted') : t('huvela.payroll.runs.track.facts.not_recorded');
      case 'publish': return t(`huvela.payroll.runs.publication.${run.publication}`);
      default: return t(`huvela.payroll.runs.payment.${run.payment}`);
    }
  };
  const at: Partial<Record<RunStep, string | null>> = {
    submit: run.submittedAt,
    approve: run.approvedAt,
    lock: run.approvedAt,
    processor: run.handedOffAt,
    result: run.resultReceivedAt,
    accepted: run.resultAcceptedAt,
  };
  const due = run.paymentDeadline ?? run.paymentDate;
  return RUN_STEPS.map((step, index) => {
    const state = stateOf(index, step);
    const when = at[step] ?? null;
    return {
      id: step,
      label: t(`huvela.payroll.runs.track.steps.${step}`),
      state,
      actors: [{ name: fact(step), at: when }],
      ...(step === 'inputs' && input.findings !== undefined ? { findings: input.findings } : {}),
      ...(step === 'pay' ? { dueOn: due, overdue: run.payment !== 'confirmed' && run.payment !== 'waived' && run.state !== 'cancelled' && due < input.today } : {}),
    };
  });
}
