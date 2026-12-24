/**
 * Ports declared by operation group `requirements/completeness` of the `people` area. Re-exported
 * by the area's `ports.ts`. The pack port these groups read (`people.requirements`) is declared in
 * `../documents/ports.ts`.
 *
 * - Completeness purposes (`registerCompletenessPurpose`): another area registers the purposes it
 *   answers for (for instance `payroll`, `filing:<obligation>`), each returning findings for many
 *   relationships on a date. This group answers `confirmation` itself; a purpose nobody registered
 *   is reported as a finding, never as complete.
 *
 * Registries are filled from composition files at boot; each `register*` returns its
 * unregistration, for tests.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import type { CompletenessFinding } from './domain/completeness';

export { BUILT_IN_PURPOSES, FINDING_STATUSES, FIX_KINDS } from './domain/completeness';
export type { CompletenessFinding, FindingSource, FindingStatus, FixKind } from './domain/completeness';

/** A purpose another area answers: its findings for many relationships on a date. */
export interface CompletenessPurpose {
  /** `payroll`, `filing:<obligation>`; never `confirmation`. */
  readonly id: string;
  readonly labelKey: string;
  findings(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate }): Promise<ReadonlyMap<Id, readonly CompletenessFinding[]>>;
}

const PURPOSE = /^[a-z][a-z0-9_]*(:[a-z0-9_.-]+)?$/;
const purposes = new Map<string, CompletenessPurpose>();

/** Registers a purpose, from the answering area's composition file. */
export function registerCompletenessPurpose(purpose: CompletenessPurpose): () => void {
  if (!PURPOSE.test(purpose.id) || purpose.id === 'confirmation') throw new TypeError(`A completeness purpose is <name> or <name>:<detail>, and not confirmation: "${purpose.id}"`);
  const taken = purposes.get(purpose.id);
  if (taken && taken !== purpose) throw new TypeError(`Completeness purpose ${purpose.id} is registered twice`);
  purposes.set(purpose.id, purpose);
  return () => {
    if (purposes.get(purpose.id) === purpose) purposes.delete(purpose.id);
  };
}

export const completenessPurpose = (id: string) => purposes.get(id);
export const completenessPurposes = () => [...purposes.values()];
