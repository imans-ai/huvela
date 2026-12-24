/**
 * One Operational Day through every stage (ADR 0042): the core's stages 1 to 5 over the day's
 * attributed marks, the Country Pack's classification as one whole, and the core findings about
 * marks and expectation. Pure: the caller loads the day's expectation, marks, treatment effects and
 * parameters, and stores what this returns.
 *
 * - An `exception`-mode day without marks takes the schedule's marks (derived, never punches).
 * - A whole expected day without marks raises `no_marks_expected_day` once the day is settled, and
 *   only an Absence time off settled, Declared Time or an applied Treatment (marks) covers it; a
 *   provisional Absence does not. The day is never turned into an absence here.
 * - A parameter the day could do without raises nothing; one the classification needed, or two
 *   sources in conflict, raises its rule finding and leaves the day `needs_review`.
 * - A pack may raise a core finding's severity, never lower it. Every cause fingerprint ends with
 *   the day's marks (`marksSeen`, the disregarded ones included), so an acknowledgement stops
 *   holding when they change.
 */
import type { LocalDate } from '../../../../kernel/time';
import type { ExpectedDay } from '../../arrangements/domain/expected';
import type { ContractView, ParameterValues } from '../../arrangements/ports';
import type { ClassificationPort, DayInput, Neighbours } from '../ports';
import { compare, exceptionMarks, intervals, pair } from './stages';
import {
  DEFAULT_SEVERITY, type Finding, type Mark, type Quantities, type ResultState, type Severity, type Slice, type TimeInterval,
} from './types';

const SEVERITY_ORDER: readonly Severity[] = ['info', 'warning', 'needs_treatment', 'blocks_closing'];

export function coreFinding(kind: keyof typeof DEFAULT_SEVERITY, anchor: string, causes: readonly string[], params: Finding['params'] = {}): Finding {
  return { kind, severity: DEFAULT_SEVERITY[kind], anchor, fingerprint: [...causes].sort().join('|'), params, pack: false };
}

/** Whether an Absence time off has settled covers the whole expected day. */
export function coveredByAbsence(expected: ExpectedDay): boolean {
  const settled = expected.excused.filter(item => !item.provisional);
  if (settled.some(item => item.wholeDay)) return true;
  const seconds = settled.reduce((sum, item) => sum + item.seconds, 0);
  return expected.contractualSeconds > 0 && seconds >= expected.contractualSeconds;
}

/** The day's marks as the calculation uses them: the schedule's on an `exception`-mode day without any. */
function marksOf(expected: ExpectedDay, marks: readonly Mark[]): { marks: readonly Mark[]; derived: readonly Mark[] } {
  if (marks.length > 0) return { marks, derived: [] };
  const derived = exceptionMarks(expected);
  return { marks: derived, derived };
}

/** The worked intervals of a day (for the days before a range, which only feed the next days' neighbours). */
export function workedIntervals(expected: ExpectedDay, marks: readonly Mark[], declared: readonly TimeInterval[]): readonly TimeInterval[] {
  return intervals(expected, pair(marksOf(expected, marks).marks).pairs, declared).worked;
}

export interface OperationalDayInput {
  readonly relationshipId: DayInput['relationshipId'];
  readonly date: LocalDate;
  readonly expected: ExpectedDay;
  /** The day's effective marks, normalised by the pack and attributed to the day. */
  readonly marks: readonly Mark[];
  /** The day's Declared Time. */
  readonly declared: readonly TimeInterval[];
  readonly contract: ContractView;
  readonly basis: DayInput['basis'];
  readonly neighbours: Neighbours;
  /** Acquisition is complete for the day, or its grace has ended. */
  readonly settled: boolean;
  /** `null` when the Legal Entity's pack implements no classification on the date. */
  readonly port: ClassificationPort | null;
  readonly parameters: ParameterValues;
  /** Deviations an applied Justification settles (`late`, `early_leave`, `missing_hours`, `unplanned_work`). */
  readonly justified: ReadonlySet<string>;
  /** Treatment Requests of the day still waiting on a decision. */
  readonly pending: readonly string[];
  /** Findings other groups contribute for the day. */
  readonly contributed: readonly Finding[];
  /** The ids of every mark of the day, disregarded ones included, sorted and joined. */
  readonly marksSeen: string;
}

export interface OperationalDay {
  readonly marks: readonly Mark[];
  readonly derivedMarks: readonly Mark[];
  readonly pairs: readonly { readonly entry: string; readonly exit: string }[];
  readonly orphans: readonly string[];
  readonly worked: readonly TimeInterval[];
  readonly slices: readonly Slice[];
  readonly quantities: Quantities;
  readonly findings: readonly Finding[];
  readonly state: ResultState;
}

/** Classifies one Operational Day. */
export function classifyOperationalDay(input: OperationalDayInput): OperationalDay {
  const { expected, port, parameters, justified } = input;
  const { marks, derived } = marksOf(expected, input.marks);
  const { pairs, orphans } = pair(marks);
  const stage = intervals(expected, pairs, input.declared);
  const comparison = compare(expected, stage.worked);
  const day: DayInput = {
    relationshipId: input.relationshipId,
    date: input.date,
    zone: expected.zone,
    expected,
    contract: input.contract,
    basis: input.basis,
    worked: stage.worked,
    breaks: stage.breaks,
    standby: stage.standby,
    neighbours: input.neighbours,
  };
  const worked = stage.worked.length > 0;

  const findings: Finding[] = [];
  let slices: readonly Slice[] = [];
  let quantities: Quantities = {};
  let state: ResultState = 'complete';
  let needsReview: readonly string[] = [];
  if (!port) {
    state = 'unsupported';
    findings.push(coreFinding('rule_unsupported', 'day', ['classification']));
  }
  else {
    const tolerated = port.tolerance(comparison, parameters);
    const classified = port.classifyDay(day, { slices: port.tag(day, parameters), tolerance: tolerated }, parameters);
    slices = classified.slices;
    quantities = classified.quantities;
    needsReview = classified.needsReview;
    findings.push(...classified.findings, ...port.protections(day, classified, parameters));
    if (tolerated.applied && tolerated.ignoredSeconds > 0) findings.push(coreFinding('within_tolerance', 'day', ['within_tolerance'], { seconds: tolerated.ignoredSeconds }));
    if (!tolerated.applied && expected.kind === 'work' && !expected.flexible) {
      const { lateSeconds, earlyLeaveSeconds } = tolerated.comparison;
      if (lateSeconds > 0 && !justified.has('late')) findings.push(coreFinding('late', 'entry', ['late'], { seconds: lateSeconds }));
      if (earlyLeaveSeconds > 0 && !justified.has('early_leave')) findings.push(coreFinding('early_leave', 'exit', ['early_leave'], { seconds: earlyLeaveSeconds }));
      const deficit = (quantities.deficit ?? 0) - lateSeconds - earlyLeaveSeconds;
      if (input.settled && deficit > 0 && worked && !justified.has('missing_hours')) findings.push(coreFinding('missing_hours', 'day', ['missing_hours'], { seconds: deficit }));
    }
    if (comparison.unplannedSeconds > 0 && !justified.has('unplanned_work')) findings.push(coreFinding('unplanned_work', 'day', ['unplanned_work'], { seconds: comparison.unplannedSeconds }));
    if (comparison.outsideCoreSeconds > 0 && worked) findings.push(coreFinding('outside_core_hours', 'day', ['outside_core_hours'], { seconds: comparison.outsideCoreSeconds }));
  }
  for (const item of parameters.unresolved) {
    if (item.status === 'conflict') findings.push(coreFinding('rule_conflict', item.key, [item.key, item.status]));
    else if (!needsReview.includes(item.key)) continue;
    else if (item.status === 'needs_review') findings.push(coreFinding('rule_needs_review', item.key, [item.key, item.status]));
    else findings.push(coreFinding('rule_unsupported', item.key, [item.key, item.status]));
  }
  if (state !== 'unsupported' && (needsReview.length > 0 || findings.some(item => item.kind === 'rule_needs_review' || item.kind === 'rule_conflict'))) state = 'needs_review';

  // Core findings about marks and expectation.
  for (const orphan of orphans) findings.push(coreFinding('odd_marks', orphan.id, [orphan.id, 'odd']));
  if (expected.state === 'unknown' && expected.reason !== 'not_tracked') findings.push(coreFinding('expectation_unknown', 'day', [expected.reason ?? 'unknown'], { reason: expected.reason ?? 'unknown' }));
  const workExpected = expected.state === 'known' && (expected.kind === 'work' || expected.holidayWorkExpected) && expected.contractualSeconds > 0;
  if (input.settled && workExpected && expected.controlMode === 'punch' && marks.length === 0 && !worked && !coveredByAbsence(expected)) {
    findings.push(coreFinding('no_marks_expected_day', 'day', ['no_marks']));
  }
  if (worked && expected.excused.some(item => item.wholeDay && !item.countsAsWorked)) {
    findings.push(coreFinding('worked_while_absent', 'day', ['worked_while_absent', ...expected.excused.map(item => item.sourceRef)]));
  }
  if (worked && expected.kind === 'rest' && expected.state === 'known') findings.push(coreFinding('work_on_rest_day', 'day', ['work_on_rest_day']));
  if (worked && expected.kind === 'holiday' && !expected.holidayWorkExpected) findings.push(coreFinding('work_on_holiday', 'day', ['work_on_holiday']));
  for (const mark of marks) {
    if (mark.annotations.includes('probable_duplicate')) findings.push(coreFinding('probable_duplicate', mark.id, [mark.id, 'probable_duplicate']));
    if (mark.annotations.includes('status_not_active')) findings.push(coreFinding('status_not_active', mark.id, [mark.id, 'status_not_active']));
    if (mark.annotations.includes('outside_zone')) findings.push(coreFinding('outside_zone', mark.id, [mark.id, 'outside_zone']));
    if (mark.annotations.includes('clock_untrusted') || mark.annotations.includes('clock_skew')) findings.push(coreFinding('clock_untrusted', mark.id, [mark.id, 'clock']));
  }
  for (const treatmentId of input.pending) findings.push(coreFinding('pending_treatment', treatmentId, [treatmentId]));
  findings.push(...input.contributed);

  const adjusted = findings.map((item) => {
    const raised = port?.severityOf?.(item.kind) ?? null;
    const severity = raised && SEVERITY_ORDER.indexOf(raised) > SEVERITY_ORDER.indexOf(item.severity) ? raised : item.severity;
    return { ...item, severity, fingerprint: `${item.fingerprint}@marks:${input.marksSeen}` };
  });

  return {
    marks,
    derivedMarks: [...derived, ...stage.derived],
    pairs: pairs.map(item => ({ entry: item.entry.id, exit: item.exit.id })),
    orphans: orphans.map(item => item.id),
    worked: stage.worked,
    slices,
    quantities,
    findings: adjusted,
    state,
  };
}
