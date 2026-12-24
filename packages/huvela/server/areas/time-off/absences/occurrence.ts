/**
 * The Occurrence Reference of an Absence: stored as its two columns, given
 * back as one value, never resolved.
 */
import type { Id } from '../../../kernel/ids';
import type { OccurrenceRef } from './schema';

/** The columns of an Occurrence Reference, both `null` without one. */
export const occurrenceColumns = (ref: OccurrenceRef | null): { occurrenceRefKind: OccurrenceRef['kind'] | null; occurrenceRefId: Id | null } => ({
  occurrenceRefKind: ref?.kind ?? null,
  occurrenceRefId: ref?.id ?? null,
});

/** The Occurrence Reference a row carries, or `null`. */
export const occurrenceRefOf = (row: { readonly occurrenceRefKind: OccurrenceRef['kind'] | null; readonly occurrenceRefId: Id | null }): OccurrenceRef | null =>
  (row.occurrenceRefKind !== null && row.occurrenceRefId !== null ? { kind: row.occurrenceRefKind, id: row.occurrenceRefId } : null);
