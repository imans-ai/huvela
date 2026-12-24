/**
 * The Notice Record (ADR 0082): immutable revisions, each the pack's plan for the notice declared.
 * The command that writes a revision writes the termination Movement's last day from the same plan,
 * so the two cannot drift.
 *
 * Hidden: the pack's port or the `generic` rule, the Legal Entity's time zone the day notice is
 * given is read in, the Journey's Reference Dates a revision gives.
 */
import { and, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, packFor, portFor } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity, timeZoneFor } from '../../../kernel/structure';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { type CaseRow, actorOf, auditSubject, subjectOf } from './cases';
import { DEFAULT_NOTICE_DAYS, type ReducedHoursOption, type Regime, notifyingPartyOf } from './domain/model';
import { type PlanResult, assessmentWindow, genericPlan } from './domain/plan';
import { notFound } from './kinds';
import { offboardingPort } from './ports';
import { journeysNotice } from './schema';

export type NoticeRow = typeof journeysNotice.$inferSelect;

export async function latestNotice(ctx: OperationContext, caseId: Id): Promise<NoticeRow | null> {
  const [row] = await ctx.tx.select().from(journeysNotice)
    .where(and(eq(journeysNotice.organizationId, ctx.organization.id), eq(journeysNotice.caseId, caseId)))
    .orderBy(desc(journeysNotice.revision))
    .limit(1);
  return row ?? null;
}

export async function noticesOf(ctx: OperationContext, caseId: Id): Promise<NoticeRow[]> {
  return ctx.tx.select().from(journeysNotice)
    .where(and(eq(journeysNotice.organizationId, ctx.organization.id), eq(journeysNotice.caseId, caseId)))
    .orderBy(journeysNotice.revision);
}

/** The day an instant falls on where the relationship's Legal Entity is. */
export async function dayOf(ctx: OperationContext, row: Pick<CaseRow, 'legalEntityId'>, at: Instant): Promise<LocalDate> {
  const on = Instant.inZone(at, TimeZone.utc).date;
  const zone = await timeZoneFor(ctx, { legalEntityId: row.legalEntityId, on });
  return Instant.inZone(at, zone.zone).date;
}

/** The window the Dismissal Assessment reads for a revision. */
export const windowOf = (notice: NoticeRow) => assessmentWindow(notice, notice.givenOn);

/** What HR declares of the notice; the rest is the plan's. */
export interface Declared {
  readonly givenAt: Instant;
  /** Whether `givenAt` is the Communication's instant. */
  readonly communicated: boolean;
  readonly regime: Regime;
  readonly requestedLastDay: LocalDate | null;
  readonly reducedHoursOption: ReducedHoursOption | null;
}

/** The plan for the notice declared: the pack's, or the `generic` rule where the pack has none. */
export async function planFor(ctx: OperationContext, row: CaseRow, declared: Declared): Promise<{ plan: PlanResult; givenOn: LocalDate; pack: string; release: string | null }> {
  const givenOn = await dayOf(ctx, row, declared.givenAt);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const employment = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const input = { notifyingParty: notifyingPartyOf(row.modality), givenOn, regime: declared.regime, requestedLastDay: declared.requestedLastDay, noticeDays: null };
  if (capability(entity, offboardingPort, givenOn).level === 'unsupported') {
    return { plan: genericPlan(input, DEFAULT_NOTICE_DAYS), givenOn, pack: 'generic', release: null };
  }
  const pack = packFor(entity);
  return { plan: portFor(entity, offboardingPort, givenOn).plan({ ...input, modality: row.modality, start: employment.start }), givenOn, pack: pack.code, release: pack.release };
}

/** Writes the next revision of the Notice Record for the notice declared, audited. */
export async function writeNotice(ctx: CommandContext, row: CaseRow, declared: Declared): Promise<NoticeRow> {
  const { plan, givenOn, pack, release } = await planFor(ctx, row, declared);
  const [notice] = await ctx.tx.insert(journeysNotice).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    revision: row.noticeRevision + 1,
    notifyingParty: notifyingPartyOf(row.modality),
    givenAt: declared.givenAt,
    givenOn,
    communicated: declared.communicated,
    regime: declared.regime,
    baseDays: plan.notice.baseDays,
    proportionalDays: plan.notice.proportionalDays,
    source: plan.notice.source,
    reducedHoursOption: declared.reducedHoursOption,
    lastDayWorked: plan.lastDayWorked,
    terminationDate: plan.terminationDate,
    projectedEnd: plan.projectedEnd,
    deadlines: plan.deadlines,
    warnings: plan.warnings,
    pack,
    packRelease: release,
    recordedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.notice_recorded',
    subject: auditSubject(row),
    changes: [{ table: journeysNotice, id: notice!.id, fields: [journeysNotice.revision, journeysNotice.regime, journeysNotice.lastDayWorked, journeysNotice.terminationDate] }],
  });
  return notice!;
}

/**
 * The offboarding Journey's Reference Dates a revision gives: the day notice is (to be) given
 * stands for `communicated_at` until the Communication gives the real one.
 */
export function referenceDatesOf(notice: NoticeRow, communicatedOn: LocalDate | null): Record<string, LocalDate> {
  return {
    last_day_worked: notice.lastDayWorked,
    termination_date: notice.terminationDate,
    communicated_at: communicatedOn ?? notice.givenOn,
    ...(notice.projectedEnd ? { projected_end: notice.projectedEnd } : {}),
  };
}
