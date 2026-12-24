/**
 * Incident records (Resolução CD/ANPD 15/2024): every security incident that
 * affected personal data is recorded, communicated or not. The record carries the day the
 * controller learned of it, from which the communication deadlines of the Country Pack count; the
 * assessment of whether it may cause relevant risk or damage, with its reasoning; the
 * communications made; and its closing. It names no affected Person: they are counted.
 *
 * Changing an incident needs `huvela.incidents.manage`; reading needs `huvela.governance.view` or it.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import type { DataClass } from '../../db/schema/columns';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { nextNumber } from '../../kernel/numbering';
import { getLegalEntity } from '../../kernel/structure';
import { Instant, type LocalDate, TimeZone } from '../../kernel/time';
import { governanceDeadline } from './deadlines';
import type { StoredDeadline } from './deadline-types';
import { type DutyStanding, type IncidentDuty, type IncidentState, closeRefusal, communicationRefusal, incidentDuties } from './domain/incidents';
import { notFound, refuse } from './errors';
import { governanceToday, incidentProtocol, incidentRecordKind } from './kinds';
import { INCIDENTS_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { incidentRecord } from './schema';
import { text, userNames } from './shared';

export interface RecordIncidentInput {
  readonly legalEntityIds: readonly Id[];
  readonly title: string;
  readonly description?: string | null;
  readonly detectedAt: Instant;
  /** The day the controller learned that personal data was affected; default today. */
  readonly awareOn?: LocalDate | null;
  readonly dataClasses: readonly DataClass[];
  readonly subjectsAffected?: number | null;
}

export interface IncidentDutyView {
  readonly duty: IncidentDuty;
  readonly dueOn: LocalDate | null;
  readonly standing: DutyStanding;
  readonly notifiedOn: LocalDate | null;
  readonly deadline: StoredDeadline | null;
}

export interface IncidentView {
  readonly id: Id;
  readonly protocol: string;
  readonly legalEntityIds: readonly Id[];
  readonly title: string;
  readonly description: string | null;
  readonly detectedAt: Instant;
  readonly awareOn: LocalDate;
  readonly dataClasses: readonly DataClass[];
  readonly subjectsAffected: number | null;
  readonly state: IncidentState;
  readonly relevantRisk: boolean | null;
  readonly assessment: string | null;
  readonly assessedAt: Instant | null;
  readonly assessedByName: string | null;
  /** The communications owed and where each stands; empty when the risk is not relevant. */
  readonly duties: readonly IncidentDutyView[];
  readonly closedAt: Instant | null;
  readonly closedByName: string | null;
  readonly recordedAt: Instant;
  readonly recordedByName: string | null;
  readonly version: number;
}

type IncidentRow = typeof incidentRecord.$inferSelect;

async function views(ctx: OperationContext, rows: readonly IncidentRow[]): Promise<IncidentView[]> {
  const day = governanceToday(ctx);
  const users = await userNames(ctx, rows.flatMap(row => [row.assessedBy, row.closedBy, row.recordedBy]));
  const name = (id: string | null) => (id ? users.get(id) ?? null : null);
  return rows.map((row) => {
    const duties = incidentDuties(row, { authority: row.deadlines.authority?.dueOn ?? null, subjects: row.deadlines.subjects?.dueOn ?? null }, day);
    return {
      id: row.id,
      protocol: row.protocol,
      legalEntityIds: row.legalEntityIds,
      title: row.title,
      description: row.description,
      detectedAt: row.detectedAt,
      awareOn: row.awareOn,
      dataClasses: row.dataClasses,
      subjectsAffected: row.subjectsAffected,
      state: row.state,
      relevantRisk: row.relevantRisk,
      assessment: row.assessment,
      assessedAt: row.assessedAt,
      assessedByName: name(row.assessedBy),
      duties: duties.map(item => ({
        ...item,
        notifiedOn: item.duty === 'authority' ? row.authorityNotifiedOn : row.subjectsNotifiedOn,
        deadline: row.deadlines[item.duty],
      })),
      closedAt: row.closedAt,
      closedByName: name(row.closedBy),
      recordedAt: row.recordedAt,
      recordedByName: name(row.recordedBy),
      version: row.version,
    };
  });
}

async function viewOf(ctx: OperationContext, row: IncidentRow): Promise<IncidentView> {
  const [found] = await views(ctx, [row]);
  return found!;
}

async function lockRow(ctx: CommandContext, id: Id): Promise<IncidentRow> {
  const [row] = await ctx.tx.select().from(incidentRecord)
    .where(and(eq(incidentRecord.organizationId, ctx.organization.id), eq(incidentRecord.id, id)))
    .for('update');
  if (!row) throw notFound('incident_record');
  ctx.expectVersion(row.version);
  return row;
}

const subjectOf = (row: Pick<IncidentRow, 'id' | 'legalEntityIds'>) => ({ kind: incidentRecordKind, id: row.id, legalEntityId: row.legalEntityIds[0] });

/** Writes an incident with its deadlines and audit event; the command and the demo seed come here. */
export async function insertIncident(ctx: CommandContext, input: RecordIncidentInput): Promise<IncidentRow> {
  const title = text(input.title);
  if (title === null) throw refuse('invalid_input', 'title_required', ['title']);
  const legalEntityIds = [...new Set(input.legalEntityIds)];
  if (legalEntityIds.length === 0) throw refuse('invalid_input', 'legal_entity_required', ['legalEntityIds']);
  for (const id of legalEntityIds) await getLegalEntity(ctx, { id });
  const now = ctx.clock.now();
  if (input.detectedAt > now) throw refuse('invalid_input', 'detected_in_future', ['detectedAt']);
  const awareOn = input.awareOn ?? governanceToday(ctx);
  if (awareOn > governanceToday(ctx)) throw refuse('invalid_input', 'aware_in_future', ['awareOn']);
  if (awareOn < Instant.inZone(input.detectedAt, TimeZone.utc).date) throw refuse('invalid_input', 'aware_before_detection', ['awareOn']);
  if (input.subjectsAffected !== undefined && input.subjectsAffected !== null && (!Number.isInteger(input.subjectsAffected) || input.subjectsAffected < 0)) {
    throw refuse('invalid_input', 'subjects_affected_invalid', ['subjectsAffected']);
  }
  const deadlines = {
    authority: await governanceDeadline(ctx, { legalEntityIds, kind: 'incidents', key: 'authority', anchor: awareOn }),
    subjects: await governanceDeadline(ctx, { legalEntityIds, kind: 'incidents', key: 'subjects', anchor: awareOn }),
  };
  const protocol = await nextNumber(ctx, incidentProtocol, { year: Number(awareOn.slice(0, 4)) });
  const [row] = await ctx.tx.insert(incidentRecord).values({
    organizationId: ctx.organization.id,
    protocol,
    legalEntityIds,
    title,
    description: text(input.description),
    detectedAt: input.detectedAt,
    awareOn,
    dataClasses: [...new Set(input.dataClasses)],
    subjectsAffected: input.subjectsAffected ?? null,
    state: 'open',
    deadlines,
    recordedAt: now,
    recordedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, { action: 'governance.incident_record.recorded', subject: subjectOf(row!) });
  return row!;
}

/** Records an incident that affected personal data, with the deadlines of its communications. */
export const recordIncident = defineCommand('governance.recordIncident', async (ctx, input: RecordIncidentInput): Promise<IncidentView> => {
  requirePermission(ctx, INCIDENTS_MANAGE);
  return viewOf(ctx, await insertIncident(ctx, input));
});

/** Writes an assessment with its audit event; the command and the demo seed come here. */
export async function assess(ctx: CommandContext, input: { id: Id; relevantRisk: boolean; assessment: string }): Promise<IncidentRow> {
  const row = await lockRow(ctx, input.id);
  if (row.state === 'closed') throw refuse('domain_rule_violated', 'incident_closed');
  const assessment = text(input.assessment);
  if (assessment === null) throw refuse('invalid_input', 'assessment_required', ['assessment']);
  const [updated] = await ctx.tx.update(incidentRecord)
    .set({ state: 'assessed', relevantRisk: input.relevantRisk, assessment, assessedAt: ctx.clock.now(), assessedBy: actorId(ctx), version: sql`${incidentRecord.version} + 1` })
    .where(eq(incidentRecord.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.incident_record.assessed',
    subject: subjectOf(row),
    changes: [{ table: incidentRecord, id: row.id, fields: [{ column: incidentRecord.relevantRisk, from: row.relevantRisk, to: input.relevantRisk }, incidentRecord.assessment] }],
  });
  return updated!;
}

/** Assesses (or reassesses) whether the incident may cause relevant risk or damage, with the reasoning and measures. */
export const assessIncident = defineCommand('governance.assessIncident', async (ctx, input: { id: Id; relevantRisk: boolean; assessment: string }): Promise<IncidentView> => {
  requirePermission(ctx, INCIDENTS_MANAGE);
  return viewOf(ctx, await assess(ctx, input));
});

/** Writes a communication with its audit event; the command and the demo seed come here. */
export async function noteCommunication(ctx: CommandContext, input: { id: Id; to: IncidentDuty; on: LocalDate }): Promise<IncidentRow> {
  const row = await lockRow(ctx, input.id);
  const refusal = communicationRefusal(row);
  if (refusal) throw refuse('domain_rule_violated', refusal);
  if (input.on > governanceToday(ctx)) throw refuse('invalid_input', 'communication_in_future', ['on']);
  if (input.on < row.awareOn) throw refuse('invalid_input', 'communication_before_awareness', ['on']);
  const field = input.to === 'authority' ? incidentRecord.authorityNotifiedOn : incidentRecord.subjectsNotifiedOn;
  const current = input.to === 'authority' ? row.authorityNotifiedOn : row.subjectsNotifiedOn;
  if (current !== null) throw refuse('domain_rule_violated', 'communication_already_noted');
  const [updated] = await ctx.tx.update(incidentRecord)
    .set({ ...(input.to === 'authority' ? { authorityNotifiedOn: input.on } : { subjectsNotifiedOn: input.on }), version: sql`${incidentRecord.version} + 1` })
    .where(eq(incidentRecord.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.incident_record.communicated',
    subject: subjectOf(row),
    changes: [{ table: incidentRecord, id: row.id, fields: [{ column: field, to: input.on }] }],
  });
  return updated!;
}

/** Notes the day a communication owed by the incident was made: to the authority or to the data subjects. */
export const noteIncidentCommunication = defineCommand('governance.noteIncidentCommunication', async (ctx, input: { id: Id; to: IncidentDuty; on: LocalDate }): Promise<IncidentView> => {
  requirePermission(ctx, INCIDENTS_MANAGE);
  return viewOf(ctx, await noteCommunication(ctx, input));
});

/** Closes an assessed incident whose communications, if any were owed, were all made. */
export const closeIncident = defineCommand('governance.closeIncident', async (ctx, input: { id: Id }): Promise<IncidentView> => {
  requirePermission(ctx, INCIDENTS_MANAGE);
  const row = await lockRow(ctx, input.id);
  const refusal = closeRefusal(row);
  if (refusal) throw refuse('domain_rule_violated', refusal);
  const [updated] = await ctx.tx.update(incidentRecord)
    .set({ state: 'closed', closedAt: ctx.clock.now(), closedBy: actorId(ctx), version: sql`${incidentRecord.version} + 1` })
    .where(eq(incidentRecord.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.incident_record.closed',
    subject: subjectOf(row),
    changes: [{ table: incidentRecord, id: row.id, fields: [{ column: incidentRecord.state, from: row.state, to: 'closed' }] }],
  });
  return viewOf(ctx, updated!);
});

/** The Organization's incidents, open ones first, newest first; closed ones only when asked. */
export const listIncidents = defineQuery('governance.listIncidents', async (ctx, input: { includeClosed?: boolean | null }): Promise<IncidentView[]> => {
  requireView(ctx, INCIDENTS_MANAGE);
  const rows = await ctx.tx.select().from(incidentRecord)
    .where(and(eq(incidentRecord.organizationId, ctx.organization.id), input.includeClosed ? undefined : sql`${incidentRecord.state} <> 'closed'`))
    .orderBy(sql`${incidentRecord.state} = 'closed'`, desc(incidentRecord.awareOn), desc(incidentRecord.protocol));
  return views(ctx, rows);
});

/** One incident. */
export const getIncident = defineQuery('governance.getIncident', async (ctx, input: { id: Id }): Promise<IncidentView> => {
  requireView(ctx, INCIDENTS_MANAGE);
  const [row] = await ctx.tx.select().from(incidentRecord).where(and(eq(incidentRecord.organizationId, ctx.organization.id), eq(incidentRecord.id, input.id)));
  if (!row) throw notFound('incident_record');
  return viewOf(ctx, row);
});
