/**
 * Record instances (ADR 0072): an owner that keeps one retention clock per instance (one per
 * Candidacy) names the instance on every record reference, and the kernel stores its subject kind
 * and id beside the Person. A reference without an instance is the Person's record under the
 * activity, as before; the two never match each other.
 */
import { type SQL, and, eq, isNull } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type Id, type SubjectKind, type SubjectRef, subjectKinds } from '../ids';
import { refuse } from './errors';

/** Refuses an instance kind no module registered (`invalid_input`, `unknown_instance_kind`). */
export function checkInstanceKind(kind: string, field: readonly string[] = ['instance']): SubjectKind {
  if (!subjectKinds.has(kind)) throw refuse('invalid_input', 'unknown_instance_kind', [...field, 'kind']);
  return kind;
}

/** The instance a caller named, its kind checked against the registry; `null` when none. */
export function instanceOf(ref: { readonly instance?: SubjectRef | null }, field: readonly string[] = ['instance']): SubjectRef | null {
  const instance = ref.instance ?? null;
  if (instance === null) return null;
  return { kind: checkInstanceKind(instance.kind, field), id: instance.id };
}

/** A stored row's instance, `null` when it names none. */
export function storedInstance(row: { readonly instanceKind: SubjectKind | null; readonly instanceId: Id | null }): SubjectRef | null {
  return row.instanceKind !== null && row.instanceId !== null ? { kind: row.instanceKind, id: row.instanceId } : null;
}

/** The columns to write for an instance. */
export function instanceValues(instance: SubjectRef | null): { instanceKind: SubjectKind | null; instanceId: Id | null } {
  return { instanceKind: instance?.kind ?? null, instanceId: instance?.id ?? null };
}

/** Matches a row's instance columns with an instance, or with none. */
export function sameInstance(columns: { readonly instanceKind: AnyPgColumn; readonly instanceId: AnyPgColumn }, instance: SubjectRef | null): SQL {
  if (instance === null) return isNull(columns.instanceId);
  return and(eq(columns.instanceKind, instance.kind), eq(columns.instanceId, instance.id))!;
}
