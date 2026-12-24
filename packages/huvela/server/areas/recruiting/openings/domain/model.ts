/**
 * The pure rules of an Opening: its states, the hiring team's shape and how a new list of members,
 * stages or criteria applies to the current one.
 */
import type { Id } from '../../../../kernel/ids';
import type { StageKind } from '../../configuration/domain/model';

export const OPENING_STATES = ['draft', 'open', 'paused', 'closed', 'cancelled'] as const;
export type OpeningState = (typeof OPENING_STATES)[number];

/** The roles of a hiring team; an approver is only a Seat of the approvals module. */
export const TEAM_ROLES = ['recruiter', 'hiring_manager', 'interviewer'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/** A Selection Criterion is a requirement the candidate meets or not, or something assessed. */
export const CRITERION_KINDS = ['requirement', 'assessed'] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

export const MAX_CRITERIA = 30;
export const MAX_TEAM = 40;

/** Where an Opening may go from where it is. */
const TRANSITIONS: Readonly<Record<OpeningState, readonly OpeningState[]>> = {
  draft: ['open', 'cancelled'],
  open: ['paused', 'closed', 'cancelled'],
  paused: ['open', 'closed', 'cancelled'],
  closed: [],
  cancelled: [],
};

export function canMove(from: OpeningState, to: OpeningState): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Whether an Opening still runs (its team works, it holds the requisition). */
export const isLive = (state: OpeningState): boolean => state === 'draft' || state === 'open' || state === 'paused';

export interface MemberLine {
  readonly personId: Id;
  readonly role: TeamRole;
  readonly lead: boolean;
}

export type TeamProblem = 'team_too_large' | 'member_repeated' | 'recruiter_required' | 'one_lead_required' | 'lead_is_a_recruiter' | 'hiring_manager_required';

/**
 * The first problem of a hiring team, or `null`: at least one recruiter, exactly one of them the
 * lead, at least one hiring manager, a Person once per role.
 */
export function teamProblem(members: readonly MemberLine[]): TeamProblem | null {
  if (members.length > MAX_TEAM) return 'team_too_large';
  const seen = new Set<string>();
  for (const member of members) {
    const key = `${member.personId}:${member.role}`;
    if (seen.has(key)) return 'member_repeated';
    seen.add(key);
    if (member.lead && member.role !== 'recruiter') return 'lead_is_a_recruiter';
  }
  if (!members.some(member => member.role === 'recruiter')) return 'recruiter_required';
  if (members.filter(member => member.lead).length !== 1) return 'one_lead_required';
  if (!members.some(member => member.role === 'hiring_manager')) return 'hiring_manager_required';
  return null;
}

/** A current membership, as the team table holds it. */
export interface CurrentMember extends MemberLine {
  readonly id: Id;
}

export interface TeamChange {
  /** Memberships that end today. */
  readonly end: readonly Id[];
  /** Memberships that start today. */
  readonly start: readonly MemberLine[];
  /** Memberships whose lead flag changes. */
  readonly relead: readonly { readonly id: Id; readonly lead: boolean }[];
}

/** How a desired team applies to the current one: memberships end and start (dated), never edited in place. */
export function teamChange(current: readonly CurrentMember[], desired: readonly MemberLine[]): TeamChange {
  const key = (member: MemberLine) => `${member.personId}:${member.role}`;
  const wanted = new Map(desired.map(member => [key(member), member]));
  const present = new Map(current.map(member => [key(member), member]));
  return {
    end: current.filter(member => !wanted.has(key(member))).map(member => member.id),
    start: desired.filter(member => !present.has(key(member))),
    relead: current.flatMap((member) => {
      const next = wanted.get(key(member));
      return next && next.lead !== member.lead ? [{ id: member.id, lead: next.lead }] : [];
    }),
  };
}

/** A stage of a running Opening. */
export interface CurrentStage {
  readonly id: Id;
  readonly kind: StageKind;
}

/** A stage as the editor sends it: an existing one by id, or a new one. */
export interface StageEdit {
  readonly id?: Id | null;
  readonly kind: StageKind;
}

export type StagePlan
  = | { readonly keep: readonly { readonly id: Id; readonly index: number }[]; readonly add: readonly number[]; readonly retire: readonly Id[] }
    | { readonly refused: 'stage_unknown' | 'stage_kind_changed' | 'stage_repeated'; readonly index: number };

/**
 * How an edited list of stages applies to a running Opening: stages are added, renamed and
 * reordered; a stage left out is retired, never deleted; a stage keeps its kind.
 */
export function stagePlan(current: readonly CurrentStage[], edited: readonly StageEdit[]): StagePlan {
  const byId = new Map(current.map(stage => [stage.id, stage]));
  const keep: { id: Id; index: number }[] = [];
  const add: number[] = [];
  const used = new Set<Id>();
  for (const [index, stage] of edited.entries()) {
    if (!stage.id) {
      add.push(index);
      continue;
    }
    const existing = byId.get(stage.id);
    if (!existing) return { refused: 'stage_unknown', index };
    if (used.has(stage.id)) return { refused: 'stage_repeated', index };
    if (existing.kind !== stage.kind) return { refused: 'stage_kind_changed', index };
    used.add(stage.id);
    keep.push({ id: stage.id, index });
  }
  return { keep, add, retire: current.filter(stage => !used.has(stage.id)).map(stage => stage.id) };
}
export const DECISION_RIGHTS = ['hiring_manager', 'lead_recruiter', 'both'] as const;
export type DecisionRight = (typeof DECISION_RIGHTS)[number];
