/**
 * Where each relationship works on a date and as what, the input of every range read: its Legal
 * Entity, Establishment and Work Location (the `work_setting` fact group), its kind, its Job (the
 * `assignment` fact group), its weekly hours (`contract_terms`), read through the people area's
 * stable reads, and its Pay Placement (this group's own Timeline: a Step, an exceptional grade).
 * Those reads run no access projection: the calling read decides access for its own subject
 * (the people area's contract for other areas). Internal to the group.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { ASSIGNMENT_GROUP, type AssignmentFact, type ContractTermsFact, WORK_SETTING_GROUP, type WorkSettingFact, factsMany } from '../../people';
import type { PayPlacementFact } from './domain/placement';
import type { Placement } from './domain/scope';
import { readPlacements } from './placement-store';

/** The `contract_terms` fact group of the people area (its constant is internal to that group). */
export const CONTRACT_TERMS = 'contract_terms';

/** One person (or proposed hire) whose range is read. */
export interface RangeSubject {
  /** The relationship id, or a caller's key for a proposed hire. */
  readonly key: string;
  readonly placement: Placement;
  readonly jobId: Id | null;
  /** The contract's weekly hours, a decimal string; `null` when not recorded. */
  readonly weeklyHours: string | null;
  readonly personId: Id | null;
  /** The Pay Placement in force (or proposed); `null`: derive the grade from the Job, no Step. */
  readonly payPlacement: PayPlacementFact | null;
}

/** Weekly hours as a decimal string, whatever form the contract terms hold them in. */
export const hoursOf = (value: unknown): string | null => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

const recordOf = (value: unknown): Readonly<Record<string, unknown>> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null);
const idOf = (value: unknown): Id | null => (typeof value === 'string' && value !== '' ? value as Id : null);

/**
 * The subject a proposal would make of a relationship on a date: what is in force, with the values
 * the proposal changes laid over it (the Job of `assignment`, the place of `work_setting`, the hours
 * of `contract_terms`, the Pay Placement). A hire's draft has nothing in force: the Legal Entity
 * and the kind come from the caller.
 */
export async function proposedSubject(
  ctx: OperationContext,
  input: { relationshipId: Id; legalEntityId: Id; kind: string; date: LocalDate; changes: Readonly<Record<string, unknown>>; payPlacement?: PayPlacementFact | null },
): Promise<RangeSubject> {
  const current = (await subjectsOf(ctx, [input.relationshipId], input.date)).get(input.relationshipId);
  const assignment = recordOf(input.changes[ASSIGNMENT_GROUP]);
  const setting = recordOf(input.changes[WORK_SETTING_GROUP]);
  const terms = recordOf(input.changes[CONTRACT_TERMS]);
  return {
    key: input.relationshipId,
    placement: {
      legalEntityId: input.legalEntityId,
      establishmentId: setting ? idOf(setting.establishmentId) : current?.placement.establishmentId ?? null,
      workLocationId: setting ? idOf(setting.workLocationId) : current?.placement.workLocationId ?? null,
      kind: current?.placement.kind ?? input.kind,
    },
    jobId: assignment ? idOf(assignment.jobId) : current?.jobId ?? null,
    weeklyHours: terms ? hoursOf(terms.weeklyHours) : current?.weeklyHours ?? null,
    personId: current?.personId ?? null,
    payPlacement: input.payPlacement === undefined ? current?.payPlacement ?? null : input.payPlacement,
  };
}

/** The subjects of many relationships on a date; relationships that do not exist are absent. */
export async function subjectsOf(ctx: OperationContext, relationshipIds: readonly Id[], date: LocalDate): Promise<Map<Id, RangeSubject>> {
  const out = new Map<Id, RangeSubject>();
  if (relationshipIds.length === 0) return out;
  const facts = await factsMany(ctx, { relationshipIds, date, groups: [ASSIGNMENT_GROUP, WORK_SETTING_GROUP, CONTRACT_TERMS] });
  const placements = await readPlacements(ctx, { relationshipIds: [...facts.keys()], date });
  for (const [id, view] of facts) {
    const assignment = view.groups[ASSIGNMENT_GROUP];
    const setting = view.groups[WORK_SETTING_GROUP];
    const terms = view.groups[CONTRACT_TERMS];
    const job = assignment?.state === 'known' ? (assignment.value as AssignmentFact) : null;
    const place = setting?.state === 'known' ? (setting.value as WorkSettingFact) : null;
    const contract = terms?.state === 'known' ? (terms.value as ContractTermsFact) : null;
    const placement = placements.get(id);
    out.set(id, {
      key: id,
      placement: {
        legalEntityId: view.legalEntityId,
        establishmentId: place?.establishmentId ?? null,
        workLocationId: place?.workLocationId ?? null,
        kind: view.kind,
      },
      jobId: job?.jobId ?? null,
      weeklyHours: hoursOf(contract?.weeklyHours),
      personId: view.personId,
      payPlacement: placement?.state === 'known' ? placement.value : null,
    });
  }
  return out;
}
