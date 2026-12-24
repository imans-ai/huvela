/**
 * Population kinds registered by an area (ADR 0061): a population a Grant may name besides Legal
 * Entities and units, defined by the area that issues the Grant. The compensation area registers
 * `compensation.review_assignment` (the rows assigned to one planner in one review); safety, the
 * people of a committee seat.
 *
 * ```ts
 * registerPopulationKind({
 *   code: 'compensation.review_assignment',
 *   members: (ctx, ref) => sql`select ${row.personId}, ${row.relationshipId} from ${row}
 *     where ${row.organizationId} = ${ctx.organization.id} and ${row.reviewId} = ${ref.reviewId} and ${row.plannerId} = ${ref.plannerId}`,
 * });
 * ```
 *
 * `members(ctx, ref)` returns a select of exactly two columns, in this order: the Person id and the
 * relationship id (null: every relationship of that Person). It is SQL composed into the
 * population query, the same predicate as the built kinds, never evaluated over pulled rows; it is
 * read as of the moment of the read, so an audited reassignment in the area's own table moves rows
 * from one Grant's population to another's without touching the Grants.
 *
 * Refused at registration (at boot): a code outside the grammar `<module folder>.<snake_case>`,
 * whose module is the owner and the only area that may issue Grants over it; a code of `access`; a
 * second registration of a code.
 */
import type { SQL } from 'drizzle-orm';
import type { OperationContext } from '../http';
import type { PopulationRef } from './schema';

export interface PopulationKind {
  /** `<module folder>.<snake_case>` (`compensation.review_assignment`); the module is the issuing area. */
  readonly code: string;
  /** The members named by `ref`: a select of two columns, Person id and relationship id (null: every one of the Person's). */
  members(ctx: OperationContext, ref: PopulationRef): SQL | Promise<SQL>;
}

const CODE = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.[a-z][a-z0-9_]*$/;

interface Registered {
  readonly code: string;
  readonly owner: string;
  readonly members: PopulationKind['members'];
}

const registered = new Map<string, Registered>();

/** The module folder a population kind's code names, or null when the code is not one. */
export function populationKindOwner(code: string): string | null {
  return CODE.exec(code)?.[1] ?? null;
}

/** Registers a population kind; called from the owner's composition file. Returns the unregistration, for tests. */
export function registerPopulationKind(kind: PopulationKind): () => void {
  const owner = populationKindOwner(kind.code);
  if (!owner) throw new TypeError(`A population kind's code is <module folder>.<snake_case>, not "${kind.code}"`);
  if (owner === 'access') throw new TypeError(`${kind.code}: the access module's populations are built in, not registered`);
  if (registered.has(kind.code)) throw new TypeError(`Population kind ${kind.code} is already registered`);
  const frozen: Registered = Object.freeze({ code: kind.code, owner, members: kind.members });
  registered.set(kind.code, frozen);
  return () => {
    if (registered.get(kind.code) === frozen) registered.delete(kind.code);
  };
}

/** A registered population kind, or null. */
export function populationKindOf(code: string): Registered | null {
  return registered.get(code) ?? null;
}

/** Every registered population kind, by code, for the boot test and diagnostics. */
export function populationKindRegistrations(): readonly { readonly code: string; readonly owner: string }[] {
  return [...registered.values()].map(item => ({ code: item.code, owner: item.owner })).sort((a, b) => a.code.localeCompare(b.code));
}
