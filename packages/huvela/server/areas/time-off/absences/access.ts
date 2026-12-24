/**
 * How absences are reached by the access module (ADR 0008, ADR 0032). An absence is about one
 * Employment Relationship: its rows are read with the Person, the relationship and its Legal Entity
 * named, so a Grant over a Legal Entity, a unit or a reporting line decides per relationship. The
 * classes do the rest: a reader with `time` alone sees dates and, through `shown_*`, the type only
 * when the type allows it; the type itself, the treatment and the notes need `health_occupational`.
 */
import type { SQL } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyTenantTable, DataClass } from '../../../db/schema/columns';
import { type ProjectedRow, authorize, population, readWithAccess } from '../../../kernel/access';
import type { QueryDescriptor } from '../../../kernel/audit';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { absenceKind } from './kinds';
import { timeOffAbsence } from './schema';

export const VIEW: PermissionCode = 'huvela.time_off.view';
export const MANAGE: PermissionCode = 'huvela.time_off.manage';
export const BACKDATE: PermissionCode = 'huvela.time_off.backdate';

const subject = { person: timeOffAbsence.personId, relationship: timeOffAbsence.relationshipId, legalEntity: timeOffAbsence.legalEntityId };

export interface AbsenceRead<R extends { id: Id }> {
  readonly capability: PermissionCode;
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  readonly fields?: Readonly<Record<string, readonly DataClass[]>>;
  readonly describe?: QueryDescriptor;
  /** The query over `time_off_absence`: `where` into its condition, `select` into its selection; each row's `id` is the absence's. */
  query(scope: { readonly where: SQL; readonly select: { readonly accessRules: SQL<string[]>; readonly accessPersonId: typeof timeOffAbsence.personId } }): Promise<readonly R[]>;
}

/** Reads absence rows through the access module, each projected by the rule that reaches it. */
export async function readAbsences<R extends { id: Id }>(ctx: OperationContext, request: AbsenceRead<R>): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: request.capability,
    subjectKind: absenceKind,
    subject,
    tables: request.tables,
    ...(request.fields ? { fields: request.fields } : {}),
    ...(request.describe ? { describe: request.describe } : {}),
    query: ({ where, select }) => request.query({ where, select: { accessRules: select.accessRules, accessPersonId: timeOffAbsence.personId } }),
  });
}

/** The viewer's population over `time_off_absence`, for counts and existence. */
export async function absencePopulation(ctx: OperationContext, capability: PermissionCode): Promise<SQL> {
  return population(ctx, { capability, subject });
}

/** The classes a write about an absence of a category touches: a health category reveals health. */
export function classesOf(category: string): readonly DataClass[] {
  return category === 'sickness' || category === 'work_accident' ? ['time', 'health_occupational'] : ['time'];
}

/** Before a write about one relationship's absence: refused about oneself, outside the population or without the classes. */
export async function authorizeAbout(ctx: OperationContext, input: { capability: PermissionCode; personId: Id; relationshipId: Id; legalEntityId: Id; category: string }): Promise<void> {
  await authorize(ctx, {
    capability: input.capability,
    subject: { personId: input.personId, relationshipId: input.relationshipId, legalEntityId: input.legalEntityId },
    classes: [...classesOf(input.category)],
  });
}
