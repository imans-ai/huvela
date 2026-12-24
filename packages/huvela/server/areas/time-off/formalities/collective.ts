/**
 * The Formalities of a Collective Absence: in Brazil the communications to the labour authority and
 * to the unions and the posting at the workplace, which the pack lists for the `collective_absence`
 * subject. `syncCollectiveFormalities` asks the pack which steps the Collective Absence requires,
 * counts each due date on the calendar of its Establishment (the first one of its scope) or of its
 * Legal Entity, and reconciles the stored ones as the absence sync does: new steps open, moved ones
 * are redated, and every open one becomes not applicable when the Collective Absence is cancelled.
 * Idempotent. The steps carry no person; they are completed or waived like any other Formality,
 * under the Permission.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { calendarOfEstablishment, calendarOfLegalEntity } from '../../../kernel/calendar';
import { capability, packFor, portFor } from '../../../kernel/country';
import { type CommandContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { reconcile } from './domain/formalities';
import { formalityKind } from './kinds';
import { type FormalitySpec, formalitiesPort } from './ports';
import { type FormalityView, readFormalities } from './reads';
import { type DueExplanation, timeOffFormality } from './schema';
import { dueOf } from './sync';

export interface CollectiveFormalitySubject {
  readonly collectiveAbsenceId: Id;
  readonly legalEntityId: Id;
  /** The Establishment whose calendar counts the due dates; `null`: the Legal Entity's. */
  readonly establishmentId: Id | null;
  readonly startsOn: LocalDate;
  /** The last day of the last period. */
  readonly endsOn: LocalDate;
  /** `false` once the Collective Absence is cancelled: its open steps are no longer applicable. */
  readonly live: boolean;
}

const subjectOf = (row: { id: Id; legalEntityId: Id }) => ({ kind: formalityKind, id: row.id, legalEntityId: row.legalEntityId });

/** Re-lists the Formalities of one Collective Absence and reconciles the stored ones. Idempotent. */
export async function syncCollectiveFormalities(ctx: CommandContext, input: CollectiveFormalitySubject): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const stored = await ctx.tx.select().from(timeOffFormality)
    .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), eq(timeOffFormality.collectiveAbsenceId, input.collectiveAbsenceId)))
    .for('update');
  const supported = capability(entity, formalitiesPort, input.startsOn).level !== 'unsupported';
  const specs: readonly FormalitySpec[] = input.live && supported
    ? portFor(entity, formalitiesPort, input.startsOn).formalities({ kind: 'collective_absence', collectiveAbsenceId: input.collectiveAbsenceId, startsOn: input.startsOn, endsOn: input.endsOn })
    : [];
  const anchors = { start: input.startsOn, end: input.endsOn, return: LocalDate.addDays(input.endsOn, 1), benefit_from: null, recorded: today(ctx.clock, entity.timeZone) };
  const calendarOn = (date: LocalDate) => (input.establishmentId
    ? calendarOfEstablishment(ctx, { establishmentId: input.establishmentId, on: date })
    : calendarOfLegalEntity(ctx, { legalEntityId: input.legalEntityId }));
  const due = new Map<string, { dueOn: LocalDate | null; explanation: DueExplanation }>();
  for (const spec of specs) due.set(spec.code, await dueOf(ctx, calendarOn, spec.due, anchors));
  const changes = reconcile(
    stored.map(row => ({ code: row.code, state: row.state, dueOn: row.dueOn, fingerprint: row.fingerprint })),
    specs.map(spec => ({ code: spec.code, dueOn: due.get(spec.code)?.dueOn ?? null, fingerprint: null })),
  );
  const pack = packFor(entity);
  for (const change of changes) {
    const spec = specs.find(item => item.code === change.code);
    const timing = due.get(change.code);
    const row = stored.find(item => item.code === change.code);
    if (change.action === 'open' && spec && timing) {
      const [created] = await ctx.tx.insert(timeOffFormality).values({
        organizationId: ctx.organization.id,
        subjectKind: 'collective_absence',
        collectiveAbsenceId: input.collectiveAbsenceId,
        legalEntityId: input.legalEntityId,
        code: spec.code,
        openCode: spec.sensitive ? null : spec.code,
        sensitive: spec.sensitive,
        kind: spec.kind,
        responsible: spec.responsible,
        pack: pack.code,
        packRelease: pack.release,
        dueOn: timing.dueOn,
        dueExplanation: timing.explanation,
        state: 'open',
      }).returning();
      await recordAuditEvent(ctx, { action: 'time-off.formality.opened', subject: subjectOf(created!), changes: [{ table: timeOffFormality, id: created!.id, fields: [timeOffFormality.code, timeOffFormality.state, timeOffFormality.dueOn] }] });
      continue;
    }
    if (!row) continue;
    if (change.action === 'redate' && timing) {
      await ctx.tx.update(timeOffFormality).set({ dueOn: timing.dueOn, dueExplanation: timing.explanation, version: row.version + 1 }).where(eq(timeOffFormality.id, row.id));
      await recordAuditEvent(ctx, { action: 'time-off.formality.redated', subject: subjectOf(row), changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.dueOn, from: row.dueOn, to: timing.dueOn }] }] });
    }
    else if (change.action === 'not_applicable' || change.action === 'restore') {
      const state = change.action === 'restore' ? 'open' : 'not_applicable';
      await ctx.tx.update(timeOffFormality).set({
        state,
        ...(change.action === 'restore' && timing ? { dueOn: timing.dueOn, dueExplanation: timing.explanation } : {}),
        version: row.version + 1,
      }).where(eq(timeOffFormality.id, row.id));
      await recordAuditEvent(ctx, { action: `time-off.formality.${state}`, subject: subjectOf(row), changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.state, from: row.state, to: state }] }] });
    }
  }
}

/** The Formalities of one Collective Absence, in due order. */
export const formalitiesOfCollective = defineQuery('time-off.formalitiesOfCollective', async (ctx, input: { collectiveAbsenceId: Id }): Promise<readonly FormalityView[]> =>
  readFormalities(ctx, and(eq(timeOffFormality.collectiveAbsenceId, input.collectiveAbsenceId), inArray(timeOffFormality.state, ['open', 'needs_rework', 'done', 'waived']))));
