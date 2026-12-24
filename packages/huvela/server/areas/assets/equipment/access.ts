/**
 * How the group's rows about a holder are read (ADR 0008, ADR 0084): every such row carries the
 * holder's Person, relationship and Legal Entity, so the access module filters them to the viewer's
 * population and removes fields of classes the viewer may not read. Rows held by a Work Location
 * carry no Person: they pass a Grant's population when its Legal Entity does, and no derived rule.
 */
import type { SQL } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AnyTenantTable } from '../../../db/schema/columns';
import { type AccessColumns, type ProjectedRow, population, readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id, SubjectKind } from '../../../kernel/ids';

/** The anchor columns of a table about a holder. */
export interface HolderTable {
  readonly personId: AnyPgColumn;
  readonly relationshipId: AnyPgColumn;
  readonly legalEntityId: AnyPgColumn;
}

const subjectOf = (table: HolderTable) => ({ person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId });

export interface HolderRead<R extends { id: Id }> {
  readonly capability: PermissionCode;
  readonly subjectKind: SubjectKind | string;
  /** The table whose anchors decide the read. */
  readonly anchors: HolderTable;
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  readonly selfOnly?: boolean;
  query(scope: { readonly where: SQL; readonly select: AccessColumns }): Promise<readonly R[]>;
}

/** Reads rows about holders through the access module. */
export async function readAboutHolders<R extends { id: Id }>(ctx: OperationContext, request: HolderRead<R>): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: request.capability,
    subjectKind: request.subjectKind,
    subject: subjectOf(request.anchors),
    tables: request.tables,
    ...(request.selfOnly ? { selfOnly: true } : {}),
    query: request.query,
  });
}

/** The viewer's population over a holder table, for counts and existence. */
export async function holderPopulation(ctx: OperationContext, capability: PermissionCode, anchors: HolderTable, options: { selfOnly?: boolean } = {}): Promise<SQL> {
  return population(ctx, { capability, subject: subjectOf(anchors), ...(options.selfOnly ? { selfOnly: true } : {}) });
}

/** A projected row's field, or `null` when the access module removed it. */
export function field<R extends { id: Id }, K extends keyof R>(row: ProjectedRow<R>, key: K): R[K] | null {
  const value = (row as unknown as Partial<R>)[key];
  return value === undefined ? null : value as R[K];
}
