/**
 * How the group's rows are reached by the access module (ADR 0008). A lot, an entry, a reservation
 * and an assignment are about one Employment Relationship: they carry its id, its Person and its
 * Legal Entity, so a Grant over an entity or a unit, the reporting line and the self rule decide
 * per row, and a row outside the viewer's population is neither returned nor counted. The area
 * never checks access itself.
 *
 * Capabilities: the worker reads their own balance and a manager their reports' under this area's
 * `huvela.time_off.request`, whose self and reporting-line rules reach `write` (registered by the
 * requests group); the manager's reach over `time` is this team lens, with the classes of the
 * reporting-line rule. HR reads under `huvela.time_off.view` through a Grant. `huvela.self.use` and
 * `huvela.team.use` stay the Host Permissions of the pages only.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyTenantTable, DataClass } from '../../../db/schema/columns';
import { type AccessColumns, type ProjectedRow, authorize, population, readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

/** The worker's and the manager's capability: open to workers only (ADR 0081). */
export const REQUEST: PermissionCode = 'huvela.time_off.request';
export const VIEW: PermissionCode = 'huvela.time_off.view';
export const MANAGE: PermissionCode = 'huvela.time_off.manage';

/** The three anchor columns of a row about one relationship. */
export interface AnchoredTable {
  readonly personId: AnyPgColumn;
  readonly relationshipId: AnyPgColumn;
  readonly legalEntityId: AnyPgColumn;
}

/** Who is reading: their own (`self`), their reports' (`team`) or anyone's in their Grant (`hr`). */
export type Lens = 'self' | 'team' | 'hr';

export const LENS_CAPABILITY: Readonly<Record<Lens, PermissionCode>> = {
  self: REQUEST,
  team: REQUEST,
  hr: VIEW,
};

const subjectOf = (table: AnchoredTable) => ({ person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId });

/** Reads rows of an anchored table through the access module under a lens. */
export async function readAnchored<R extends { id: Id }>(ctx: OperationContext, input: {
  lens: Lens;
  subjectKind: string;
  table: AnchoredTable & AnyTenantTable;
  tables?: readonly AnyTenantTable[];
  /** The area's query: `where` into its condition, `select` (the access columns) into its selection. */
  query(where: SQL, select: AccessColumns): Promise<readonly R[]>;
}): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: LENS_CAPABILITY[input.lens],
    subjectKind: input.subjectKind,
    subject: subjectOf(input.table),
    tables: input.tables ?? input.table,
    ...(input.lens === 'self' ? { selfOnly: true } : {}),
    query: ({ where, select }) => input.query(where, select),
  });
}

/** The viewer's population over an anchored table, for counts and existence. */
export async function anchoredPopulation(ctx: OperationContext, lens: Lens, table: AnchoredTable): Promise<SQL> {
  return population(ctx, { capability: LENS_CAPABILITY[lens], subject: subjectOf(table), ...(lens === 'self' ? { selfOnly: true } : {}) });
}

/** Before a write about one relationship's time off. */
export async function authorizeAbout(ctx: OperationContext, input: {
  capability: PermissionCode;
  relationship: { readonly id: Id; readonly personId: Id; readonly legalEntityId: Id };
  classes?: readonly DataClass[];
  selfOnly?: boolean;
}): Promise<void> {
  await authorize(ctx, {
    capability: input.capability,
    subject: { personId: input.relationship.personId, relationshipId: input.relationship.id, legalEntityId: input.relationship.legalEntityId },
    classes: input.classes ?? ['time'],
    ...(input.selfOnly ? { selfOnly: true } : {}),
  });
}
