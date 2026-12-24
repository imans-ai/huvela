/**
 * Ports declared by operation group `rosters` of the `worktime` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * - `worktime.rosters`, the pack port that checks a publication (`validateRoster`): the pack
 *   answers each member's `RosterPolicy` (thresholds from its parameters and which rule is a block,
 *   a hard block a publisher may override with a reason, or a warning), and applies it with
 *   `evaluateRoster`. Not statutory: the `generic` pack implements it from Company Policy values.
 * - The reason-free roster constraints: `registerRosterConstraintSource`, answered by
 *   `occupational-health` (a restriction that limits night work) and by whatever knows a worker is
 *   a minor; never the reason. Until one registers, the check reads none.
 *
 * Each `register*` returns its unregistration, for tests.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { RosterCheck, RosterConstraint, RosterFinding } from './domain/checks';

export type {
  CheckedShift, MemberCheck, PlannedKind, RosterCheck, RosterCode, RosterConstraint, RosterFinding, RosterLimit, RosterPolicy, RosterRule, TimedSegment,
} from './domain/checks';
export { PLANNED_KINDS, ROSTER_CODES, ROSTER_LIMITS, evaluateRoster, nightSeconds, parameterNumber, shiftSegments } from './domain/checks';

/** What a Country Pack implements for rosters. */
export interface RosterRules {
  /** The `worktime.*` parameters the check reads, resolved for each member on the roster's first date. */
  readonly parameters: readonly string[];
  /** Pure: the findings of a publication, normally `evaluateRoster(check, policyOf)` with the pack's policy per member. */
  validateRoster(check: RosterCheck): readonly RosterFinding[];
}

export const rostersPort = definePort<RosterRules>({
  name: 'worktime.rosters',
  statutory: false,
  labelKey: 'huvela.worktime.rosters.ports.rosters',
});

/** Reason-free constraints on planning some relationships over a range. */
export interface RosterConstraintSource {
  readonly id: string;
  constraints(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<readonly RosterConstraint[]>;
}

const constraintSources = new Map<string, RosterConstraintSource>();

/** Registers a source of reason-free roster constraints; several may be registered, each once. */
export function registerRosterConstraintSource(source: RosterConstraintSource): () => void {
  const taken = constraintSources.get(source.id);
  if (taken && taken !== source) throw new TypeError(`Roster constraint source ${source.id} is registered twice`);
  constraintSources.set(source.id, source);
  return () => {
    if (constraintSources.get(source.id) === source) constraintSources.delete(source.id);
  };
}

/** The registered constraint sources. */
export const rosterConstraintSources = (): readonly RosterConstraintSource[] => [...constraintSources.values()];
