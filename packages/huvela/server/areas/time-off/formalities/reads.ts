/**
 * Reading Absence Formalities: the steps of one absence for its page, and the worklist of steps due
 * or overdue for the leaves page and Home. Timing is computed when read (ADR 0012). A step whose
 * code reveals health shows to a reader without `health_occupational` as "a step" with its date
 * only.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type CompletionMode, type FormalityState, type FormalityTiming, isActionable, timingOf } from './domain/formalities';
import type { FormalityKind, FormalityResponsible } from './domain/vocabulary';
import { VIEW, formalityKind } from './kinds';
import { formalityCompleter } from './ports';
import { type DueExplanation, timeOffFormality } from './schema';

export interface FormalityView {
  readonly id: Id;
  readonly absenceId: Id | null;
  readonly collectiveAbsenceId: Id | null;
  readonly personId: Id | null;
  /** The pack's code, or `null` when the reader may not see what the step reveals. */
  readonly code: string | null;
  readonly kind: FormalityKind;
  readonly responsible: FormalityResponsible;
  readonly dueOn: LocalDate | null;
  readonly dueExplanation: DueExplanation;
  readonly state: FormalityState;
  readonly timing: FormalityTiming;
  readonly completion: CompletionMode | null;
  readonly evidenceReference: string | null;
  readonly hasEvidenceDocument: boolean;
  readonly note: string | null;
  /** The module that completes it in Huvela, or `null`: HR records it locally. */
  readonly completedBy: string | null;
  readonly completedAt: string | null;
  readonly version: number;
}

type Row = {
  id: Id;
  absenceId: Id | null;
  collectiveAbsenceId: Id | null;
  personId: Id | null;
  code: string;
  openCode: string | null;
  kind: FormalityKind;
  responsible: FormalityResponsible;
  dueOn: LocalDate | null;
  dueExplanation: DueExplanation;
  state: FormalityState;
  completion: CompletionMode | null;
  evidenceReference: string | null;
  evidenceDocumentId: Id | null;
  note: string | null;
  completedAt: string | null;
  version: number;
};

const todayOf = (ctx: OperationContext): LocalDate => LocalDate.parse(ctx.clock.now().slice(0, 10));

export async function readFormalities(ctx: OperationContext, condition: ReturnType<typeof and>): Promise<FormalityView[]> {
  const today = todayOf(ctx);
  const rows = await readWithAccess<Row>(ctx, {
    capability: VIEW,
    subjectKind: formalityKind,
    subject: { person: timeOffFormality.personId, relationship: timeOffFormality.relationshipId, legalEntity: timeOffFormality.legalEntityId },
    tables: timeOffFormality,
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffFormality.id,
      absenceId: timeOffFormality.absenceId,
      collectiveAbsenceId: timeOffFormality.collectiveAbsenceId,
      personId: timeOffFormality.personId,
      code: timeOffFormality.code,
      openCode: timeOffFormality.openCode,
      kind: timeOffFormality.kind,
      responsible: timeOffFormality.responsible,
      dueOn: timeOffFormality.dueOn,
      dueExplanation: timeOffFormality.dueExplanation,
      state: timeOffFormality.state,
      completion: timeOffFormality.completion,
      evidenceReference: timeOffFormality.evidenceReference,
      evidenceDocumentId: timeOffFormality.evidenceDocumentId,
      note: timeOffFormality.note,
      completedAt: timeOffFormality.completedAt,
      version: timeOffFormality.version,
      ...select,
    }).from(timeOffFormality)
      .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), condition, where))
      .orderBy(sql`${timeOffFormality.dueOn} asc nulls last`, asc(timeOffFormality.createdAt))
      .limit(500) as unknown as Promise<Row[]>,
  });
  return rows.map((row): FormalityView => {
    const code = row.accessHidden.includes('code') ? row.openCode ?? null : row.code ?? null;
    return {
      id: row.id,
      absenceId: row.absenceId ?? null,
      collectiveAbsenceId: row.collectiveAbsenceId ?? null,
      personId: row.personId ?? null,
      code,
      kind: row.kind!,
      responsible: row.responsible!,
      dueOn: row.dueOn ?? null,
      dueExplanation: row.dueExplanation!,
      state: row.state!,
      timing: timingOf({ state: row.state!, dueOn: row.dueOn ?? null, today }),
      completion: row.completion ?? null,
      evidenceReference: row.evidenceReference ?? null,
      hasEvidenceDocument: (row.evidenceDocumentId ?? null) !== null,
      note: row.note ?? null,
      completedBy: code ? formalityCompleter(code)?.module ?? null : null,
      completedAt: row.completedAt ?? null,
      version: row.version!,
    };
  });
}

/** The Formalities of one absence, in due order. */
export const formalitiesOfAbsence = defineQuery('time-off.formalitiesOfAbsence', async (ctx, input: { absenceId: Id }): Promise<readonly FormalityView[]> =>
  readFormalities(ctx, and(eq(timeOffFormality.absenceId, input.absenceId), inArray(timeOffFormality.state, ['open', 'needs_rework', 'done', 'waived']))));

export interface FormalityWorkItem extends FormalityView {
  readonly personName: string;
}

export interface FormalityWorklist {
  readonly items: readonly FormalityWorkItem[];
  readonly overdue: number;
  readonly dueSoon: number;
}

/** Steps still to do in the reader's population: overdue first, then due soon, then the rest. */
export const formalityWorklist = defineQuery('time-off.formalityWorklist', async (ctx, input: { legalEntityId?: Id | null; timing?: 'overdue' | 'due_soon' | 'open' | null }): Promise<FormalityWorklist> => {
  const views = await readFormalities(ctx, and(
    inArray(timeOffFormality.state, ['open', 'needs_rework']),
    ...(input.legalEntityId ? [eq(timeOffFormality.legalEntityId, input.legalEntityId)] : []),
  ));
  const open = views.filter(view => isActionable(view.state));
  const wanted = input.timing && input.timing !== 'open' ? open.filter(view => view.timing === input.timing) : open;
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(wanted.flatMap(view => (view.personId ? [view.personId] : [])))], purpose: 'everyday' });
  const order: Record<FormalityTiming, number> = { overdue: 0, due_soon: 1, upcoming: 2, no_deadline: 3, closed: 4 };
  return {
    items: [...wanted].sort((a, b) => order[a.timing] - order[b.timing]).map(view => ({ ...view, personName: view.personId ? names.get(view.personId) ?? '' : '' })),
    overdue: open.filter(view => view.timing === 'overdue').length,
    dueSoon: open.filter(view => view.timing === 'due_soon').length,
  };
});
