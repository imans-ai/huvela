/**
 * The offboarding group's response shapes, mirroring the routes of
 * `/api/huvela/ui/journeys/offboarding` (client code never imports server code), and the pure
 * helpers its screens share: the case's stages and the notice timeline with its table twin.
 */
import type { Lane, LaneTone, Stage, StageState } from '../../../kernel/visual';

/** A calendar date some days later (or earlier); the visual kernel's own helper sits behind its Vue entry. */
export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

export const OFFBOARDING_STATES = ['requested', 'planning', 'deciding', 'decided', 'communicated', 'closed', 'withdrawn', 'rejected'] as const;
export type OffboardingState = (typeof OFFBOARDING_STATES)[number];

export const MODALITIES = ['resignation', 'dismissal', 'dismissal_for_cause', 'mutual_agreement', 'end_of_term', 'early_term_break', 'death', 'engagement_end'] as const;
export type Modality = (typeof MODALITIES)[number];
export type Initiator = 'worker' | 'line_manager' | 'hr' | 'trial_review' | 'term_end';

export const REGIMES = ['worked', 'in_lieu', 'waived', 'none'] as const;
export type Regime = (typeof REGIMES)[number];
export const REDUCED_HOURS_OPTIONS = ['two_hours_daily', 'seven_days'] as const;
export type ReducedHoursOption = (typeof REDUCED_HOURS_OPTIONS)[number];
export const COMMUNICATION_MODES = ['in_person', 'remote', 'registered_letter'] as const;
export type CommunicationMode = (typeof COMMUNICATION_MODES)[number];
export const ACKNOWLEDGEMENTS = ['acceptance', 'refused_with_witnesses', 'not_reached'] as const;
export type Acknowledgement = (typeof ACKNOWLEDGEMENTS)[number];
export const HANDOVER_STATES = ['open', 'agreed', 'done', 'not_needed'] as const;
export type HandoverState = (typeof HANDOVER_STATES)[number];
export const DEPARTURE_FACTORS = [
  'pay_and_benefits', 'career_growth', 'management', 'workload', 'schedule', 'commute', 'work_environment', 'personal_reasons', 'relocation', 'studies', 'other',
] as const;
export const REHIRE_CATEGORIES = ['open_legal_matter', 'dismissal_for_cause', 'integrity_finding'] as const;
export type RehireCategory = (typeof REHIRE_CATEGORIES)[number];
export type FindingOutcome = 'clear' | 'warn' | 'review' | 'block' | 'unknown';
export type ProtectionOutcome = 'none' | 'warn' | 'review' | 'block' | 'unknown';

export const STATE_COLORS: Readonly<Record<OffboardingState, 'neutral' | 'info' | 'warning' | 'success' | 'error'>> = {
  requested: 'warning',
  planning: 'info',
  deciding: 'info',
  decided: 'warning',
  communicated: 'success',
  closed: 'neutral',
  withdrawn: 'neutral',
  rejected: 'error',
};

export interface CaseSummary {
  readonly id: string;
  readonly named: boolean;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly relationshipId: string | null;
  readonly legalEntityId: string | null;
  readonly modality: Modality | null;
  readonly initiator: Initiator | null;
  readonly state: OffboardingState;
  readonly disclosed: boolean;
  readonly lastDayWorked: string | null;
  readonly terminationDate: string | null;
  readonly requestedAt: string | null;
  readonly communicatedAt: string | null;
  readonly version: number;
}

export interface PlanDeadline {
  readonly code: string;
  readonly owner: string;
  readonly due: string;
  readonly reference: string;
  readonly waivable: boolean;
}

export interface PlanWarning {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface NoticeView {
  readonly revision: number;
  readonly notifyingParty: 'employer' | 'worker';
  readonly givenAt: string;
  readonly givenOn: string;
  readonly communicated: boolean;
  readonly regime: Regime;
  readonly baseDays: number;
  readonly proportionalDays: number;
  readonly source: 'law' | 'agreement' | 'contract' | 'organization';
  readonly reducedHoursOption: ReducedHoursOption | null;
  readonly lastDayWorked: string;
  readonly terminationDate: string;
  readonly projectedEnd: string | null;
  readonly deadlines: readonly PlanDeadline[];
  readonly warnings: readonly PlanWarning[];
  readonly pack: string;
  readonly createdAt: string;
}

export interface StoredFinding {
  readonly source: string;
  readonly code: string;
  readonly outcome: FindingOutcome;
  readonly attestation: string | null;
  readonly attestedBy: string | null;
  readonly attestedAt: string | null;
}

export interface AssessmentView {
  readonly revision: number;
  readonly noticeRevision: number;
  readonly windowFrom: string;
  readonly windowUntil: string;
  readonly findings: readonly StoredFinding[];
  readonly outcome: ProtectionOutcome;
  readonly current: boolean;
  readonly computedAt: string;
  readonly version: number;
}

export interface CommunicationView {
  readonly communicatedAt: string;
  readonly mode: CommunicationMode;
  readonly byName: string | null;
  readonly witnesses: readonly string[];
  readonly noticeDocumentVersionId: string | null;
  readonly acknowledgement: Acknowledgement;
}

export interface MemberView {
  readonly personId: string | null;
  readonly name: string | null;
  readonly addedAt: string;
}

export interface HoldingView {
  readonly kind: string;
  readonly label: string;
  readonly ref: string;
  readonly command: string;
  readonly proposedAction: 'reassign' | 'appoint_acting' | 'end' | 'revoke' | 'return' | 'carry_over';
  readonly due: string | null;
  readonly source: string;
}

export interface HandoverItemView {
  readonly id: string;
  readonly topic: string;
  readonly description: string | null;
  readonly successorPersonId: string | null;
  readonly successorName: string | null;
  readonly state: HandoverState;
  readonly dueOn: string | null;
  readonly version: number;
}

export interface ExitView {
  readonly id: string;
  readonly state: 'scheduled' | 'held' | 'declined' | 'not_offered';
  readonly interviewerName: string | null;
  readonly scheduledOn: string | null;
  readonly heldOn: string | null;
  readonly notes: string | null;
  readonly departureFactors: readonly string[];
  readonly hidden: boolean;
  readonly version: number;
}

export interface RehireView {
  readonly id: string;
  readonly category: RehireCategory;
  readonly note: string;
  readonly state: 'set' | 'confirmed';
  readonly expiresOn: string;
  readonly setByMe: boolean;
  readonly version: number;
}

export interface OffboardingCaseView extends CaseSummary {
  readonly reasonCode: string;
  readonly regime: Regime;
  readonly announceFrom: string | null;
  readonly proposedLastDay: string | null;
  readonly justification: string | null;
  readonly movementId: string | null;
  readonly movementState: string | null;
  readonly journeyId: string | null;
  readonly appliedAtCommunication: boolean;
  readonly notices: readonly NoticeView[];
  readonly assessment: AssessmentView | null;
  readonly protection: ProtectionOutcome;
  readonly communication: CommunicationView | null;
  readonly members: readonly MemberView[];
  readonly holdings: readonly HoldingView[];
  readonly holdingsUnanswered: readonly string[];
  readonly handover: readonly HandoverItemView[];
  readonly exitConversation: ExitView | null;
  readonly rehireNote: RehireView | null;
  readonly openStatutoryItems: number;
  readonly may: {
    readonly manage: boolean;
    readonly plan: boolean;
    readonly submit: boolean;
    readonly communicate: boolean;
    readonly close: boolean;
    readonly withdraw: boolean;
    readonly offerExit: boolean;
    readonly recordExit: boolean;
    readonly setRehireNote: boolean;
  };
}

export interface CaseChanged {
  readonly caseId: string;
  readonly state: OffboardingState;
  readonly version: number;
}

const STEPS = ['planning', 'deciding', 'decided', 'communicated', 'closed'] as const;

/** The case's road as stages (`StageTrack`): done before the state, current at it, waiting after. */
export function caseStages(state: OffboardingState, label: (step: string) => string): Stage[] {
  const at = state === 'requested' ? 0 : STEPS.indexOf(state as (typeof STEPS)[number]);
  const stopped = state === 'withdrawn' || state === 'rejected';
  return STEPS.map((step, index) => {
    let stage: StageState = 'waiting';
    if (stopped) stage = index === 0 ? 'blocked' : 'skipped';
    else if (index < at || (step === 'closed' && state === 'closed')) stage = 'done';
    else if (index === at) stage = 'current';
    return { id: step, label: label(step), state: stage };
  });
}

/** One row of the notice timeline and its table twin: a dated fact of the Notice Record or a deadline. */
export interface NoticeEntry {
  readonly id: string;
  readonly on: string;
  /** A copy key and its parameters. */
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string>>;
  /** Where the date comes from: the Notice Record, the pack's deadlines or the Communication. */
  readonly source: 'notice' | 'deadline' | 'communication';
}

/** The dated facts of the latest Notice Record, in order, for the timeline and its table. */
export function noticeEntries(notice: NoticeView, communicatedAt: string | null): NoticeEntry[] {
  const entries: NoticeEntry[] = [
    { id: 'given', on: notice.givenOn, labelKey: 'huvela.journeys.offboarding.timeline.given', source: communicatedAt ? 'communication' : 'notice' },
    { id: 'last_day', on: notice.lastDayWorked, labelKey: 'huvela.journeys.offboarding.timeline.last_day', source: 'notice' },
  ];
  if (notice.terminationDate !== notice.lastDayWorked) entries.push({ id: 'termination', on: notice.terminationDate, labelKey: 'huvela.journeys.offboarding.timeline.termination', source: 'notice' });
  if (notice.projectedEnd) entries.push({ id: 'projected_end', on: notice.projectedEnd, labelKey: 'huvela.journeys.offboarding.timeline.projected_end', source: 'notice' });
  for (const deadline of notice.deadlines) {
    entries.push({ id: `deadline:${deadline.code}`, on: deadline.due, labelKey: 'huvela.journeys.offboarding.timeline.deadline', params: { code: deadline.code }, source: 'deadline' });
  }
  return entries.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}

/** The notice timeline's lanes: the notice period as a segment, the dates as markers on it. */
export function noticeLanes(notice: NoticeView, entries: readonly NoticeEntry[], copy: { notice: string; deadlines: string; label: (entry: NoticeEntry) => string; regime: string }): Lane[] {
  const tone: LaneTone = notice.regime === 'worked' ? 'primary' : 'info';
  const end = notice.projectedEnd ?? notice.lastDayWorked;
  return [
    {
      id: 'notice',
      label: copy.notice,
      segments: [{ id: 'period', from: notice.givenOn, to: addDays(end, 1), label: copy.regime, tone, ...(notice.regime === 'in_lieu' ? { pattern: 'dashed' as const } : {}) }],
      markers: entries.filter(entry => entry.source !== 'deadline').map(entry => ({ id: entry.id, on: entry.on, label: copy.label(entry) })),
    },
    {
      id: 'deadlines',
      label: copy.deadlines,
      segments: [],
      markers: entries.filter(entry => entry.source === 'deadline').map(entry => ({ id: entry.id, on: entry.on, label: copy.label(entry) })),
    },
  ];
}

/** The protection sources the assessment names in words; another source shows its code. */
export const KNOWN_SOURCES = ['time-off.protection_facts', 'occupational-health.unfit_at_termination', 'rules.protection_clauses', 'journeys.representation'] as const;

/** The copy key of a protection source, or `null` for one shown by its code. */
export const sourceLabelKey = (source: string): string | null =>
  ((KNOWN_SOURCES as readonly string[]).includes(source) ? `huvela.journeys.offboarding.assessment.sources.${source.replace(/[.-]/g, '_')}` : null);
