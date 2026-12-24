/**
 * The About Subject of an admission and its response (ADR 0074): the record they are
 * about, as a registered subject kind and an id, named by the admitting area. A Respondent is
 * admitted once per collection and subject, so one interviewer scores two candidates in one
 * collection and a learner answers one evaluation per session; an admission with no subject is
 * unique per collection and Respondent, as before.
 */
import { type SQL, and, eq, isNull } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { HuvelaError } from '../errors';
import { Id, type SubjectKind, type SubjectRef, subjectKinds } from '../ids';

/** What an admission and its response are about. */
export type About = SubjectRef;

/** The subject an area names, checked: a registered subject kind and a UUID; none stays `null`. */
export function parseAbout(about: About | null | undefined): About | null {
  if (about === null || about === undefined) return null;
  const issues: { path: (string | number)[]; message: string }[] = [];
  if (typeof about !== 'object' || !subjectKinds.has(about.kind)) issues.push({ path: ['about', 'kind'], message: 'A registered subject kind' });
  if (typeof about !== 'object' || !Id.is(about.id)) issues.push({ path: ['about', 'id'], message: 'A UUID' });
  if (issues.length > 0) throw new HuvelaError('invalid_input', { message: 'The about subject is a registered subject kind and an id', details: { issues } });
  return { kind: subjectKinds.parse(about.kind), id: Id.parse(about.id) };
}

/** The subject a stored row is about, or `null`. */
export function aboutOf(row: { readonly aboutKind: string | null; readonly aboutId: Id | null }): About | null {
  return row.aboutKind !== null && row.aboutId !== null ? { kind: row.aboutKind as SubjectKind, id: row.aboutId } : null;
}

/** Rows about exactly this subject; `null` matches the rows about none. */
export function aboutIs(columns: { readonly kind: AnyPgColumn; readonly id: AnyPgColumn }, about: About | null): SQL {
  return about === null ? isNull(columns.id) : and(eq(columns.kind, about.kind), eq(columns.id, about.id))!;
}

/** The columns of a row about this subject, for an insert. */
export const aboutColumns = (about: About | null) => ({ aboutKind: about?.kind ?? null, aboutId: about?.id ?? null });
