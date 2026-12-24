/**
 * Ports declared by operation group `movements/engine` of the `people` area (Country Pack ports,
 * registries other areas fill). Re-exported by the area's `ports.ts`, the file Country Packs
 * import.
 *
 * - Movement warning sources: another area adds warnings to a Movement of some types while it is
 *   proposed (safety's and occupational health's "exam not done by the effective date"). A warning
 *   informs and never stops a submission. Registered from the contributing module's composition
 *   file; `register*` returns its unregistration, for tests. The form's panels for the same
 *   Movement (career's readiness for a promotion) are client contributions: `registerMovementPanel`
 *   in `app/areas/people/frames`.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_TYPES, type MovementType } from '../../relationships/core/domain/movement-types';

/** The Movement as it is proposed: what a warning source reads. */
export interface MovementProposal {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly type: MovementType;
  readonly effectiveDate: LocalDate;
  /** A code of the `people.movement_reason` Catalog, or `null`. */
  readonly reasonCode: string | null;
  /** The absolute values by fact-group code, as the groups shaped them (never deltas). */
  readonly changes: Readonly<Record<string, unknown>>;
}

/** One warning: its copy key in the source's own locale file and its parameters. */
export interface MovementWarning {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/**
 * A source of warnings for the Movement form. The proposer (HR, or the manager for the types a
 * manager starts) reads every warning, so a warning carries no reason and no fact of a class the
 * proposer may not read ("an occupational exam is due before the new role", never which or why).
 * A source that refuses (an `HuvelaError`) adds nothing.
 */
export interface MovementWarningSource {
  /** `<module folder>.<snake_case>` (`safety.exam_before_change`). */
  readonly key: string;
  /** The Movement types it is asked about. */
  readonly appliesTo: readonly MovementType[];
  /** Position among the sources; gaps of ten. Sources without one follow, by key. */
  readonly order?: number;
  warnings(ctx: OperationContext, proposal: MovementProposal): Promise<readonly MovementWarning[]>;
}

const SOURCE_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const sources = new Map<string, MovementWarningSource>();

/** Registers a warning source, from the contributing module's composition file; returns its unregistration, for tests. */
export function registerMovementWarningSource(source: MovementWarningSource): () => void {
  if (!SOURCE_KEY.test(source.key)) throw new TypeError(`Movement warning source key ${source.key} must be <module folder>.<snake_case>`);
  const unknown = source.appliesTo.find(type => !(MOVEMENT_TYPES as readonly string[]).includes(type));
  if (unknown !== undefined || source.appliesTo.length === 0) throw new TypeError(`Movement warning source ${source.key} must name Movement types it applies to`);
  const taken = sources.get(source.key);
  if (taken && taken !== source) throw new TypeError(`Movement warning source ${source.key} is registered twice`);
  sources.set(source.key, source);
  return () => {
    if (sources.get(source.key) === source) sources.delete(source.key);
  };
}

/** The sources asked about a Movement type, by `order`, then key. */
export const movementWarningSources = (type: MovementType): readonly MovementWarningSource[] => [...sources.values()]
  .filter(source => source.appliesTo.includes(type))
  .sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || a.key.localeCompare(b.key));
