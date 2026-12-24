import { and, desc, eq, ne } from 'drizzle-orm';
import { defineEventType, publish } from '../../../kernel/outbox';
import { accessContext, scopesOf } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { getDocument } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { type Instant, type LocalDate, today } from '../../../kernel/time';
import { z } from 'zod';
import { permission, publishedOn, required, rule, tenant } from '../exposure/store';
import { safetyEnvironment, safetyGroup, safetyGroupVersion } from '../exposure/schema';
import { projectOccurrence, type Reader, type Party, type Witness } from './domain';
import { consequences, kinds, occurrencePack, type Consequence, type Kind } from './ports';
import { reportedChoices, safetyCause, safetyInvestigation, safetyOccurrence as t, safetyOccurrenceReporter as reporters, type ReportedAs } from './schema';
import { pendingReportability } from './reports';
import { startAccidentDeadline } from './deadlines';

export const occurrenceKind = defineSubjectKind('safety_occurrence');
export const OCCURRENCES = 'huvela.safety.occurrences_manage';
export const occurrenceReported = defineEventType('safety.occurrence.reported.v1', z.object({}));
export const occurrenceClosed = defineEventType('safety.occurrence.closed.v1', z.object({}));
export type Occurrence = typeof t.$inferSelect;
export const receipt = ({ id, state, version }: Occurrence) => ({ id, state, version });
export const subject = (row: Occurrence) => ({ kind: occurrenceKind, id: row.id, legalEntityId: row.legalEntityId });

export function nonblank(value: string, key: string) {
  if (typeof value !== 'string' || !value.trim()) rule(key, 'invalid_input');
  return value.trim();
}

export async function reachedOccurrence(ctx: OperationContext, id: Id, lock = false, includeReferred = false) {
  permission(ctx, OCCURRENCES);
  const scopes = ctx.actor.kind === 'machine' ? null : await scopesOf(ctx, { capability: OCCURRENCES });
  const query = ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id), scopes?.where({ legalEntity: t.legalEntityId }), includeReferred ? undefined : ne(t.state, 'referred')));
  return required((await (lock ? query.for('update') : query))[0], 'occurrence');
}

export async function updateOccurrence(ctx: CommandContext, row: Occurrence, patch: Partial<typeof t.$inferInsert>, verb: string) {
  const [updated] = await ctx.tx.update(t).set({ ...patch, version: row.version + 1 }).where(and(tenant(ctx, t), eq(t.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: `safety.occurrence.${verb}`, subject: subject(row), changes: [{ table: t, id: row.id, fields: [t.state, t.version] }] });
  return updated!;
}

interface ReportInput {
  establishmentId: Id;
  environmentId?: Id;
  reportedAs: ReportedAs;
  account: string;
  on?: LocalDate;
  occurredAt?: Instant;
  endedAt?: Instant;
  discoveredOn?: LocalDate;
  place?: string;
  measures?: string;
  sceneDocuments?: Id[];
  injuryPhotographs?: readonly unknown[];
}

async function fileReport(ctx: CommandContext, input: Omit<ReportInput, 'reportedAs'> & { reportedAs: ReportedAs | null }, mode: 'named' | 'unattributed' | 'health', behalf?: Id) {
  permission(ctx, mode === 'health' ? 'huvela.occupational_health.determine' : behalf ? 'huvela.team.use' : 'huvela.self.use');
  if (mode !== 'health' && (!input.reportedAs || !reportedChoices.includes(input.reportedAs))) rule('invalid_report_choice', 'invalid_input');
  if (mode === 'unattributed' && !['near_miss', 'hazard', 'work_refusal'].includes(input.reportedAs ?? '')) rule('unattributed_choice', 'invalid_input');
  if (input.injuryPhotographs?.length || (mode === 'unattributed' && input.sceneDocuments?.length)) rule('report_attachments_not_allowed', 'invalid_input');
  const account = nonblank(input.account, 'account_required');
  const establishment = await getEstablishment(ctx, { id: input.establishmentId });
  const entity = await getLegalEntity(ctx, { id: establishment.legalEntityId });
  const now = ctx.clock.now();
  const date = today(ctx.clock, entity.timeZone);
  const on = input.on ?? date;
  if ((input.endedAt && (!input.occurredAt || input.endedAt < input.occurredAt)) || on > date || (input.discoveredOn && (input.discoveredOn < on || input.discoveredOn > date))) rule('invalid_occurrence_dates', 'invalid_input');
  if (input.environmentId) {
    const e = safetyEnvironment;
    const [environment] = await ctx.tx.select().from(e).where(and(tenant(ctx, e), eq(e.id, input.environmentId), eq(e.establishmentId, establishment.id)));
    if (!environment || environment.from > on || (environment.to && on >= environment.to)) rule('occurrence_environment', 'invalid_input');
  }
  for (const id of input.sceneDocuments ?? []) {
    const document = await getDocument(ctx, { id });
    if (document.dataClass.startsWith('health_') || document.personId || document.relationshipId || document.legalEntityId !== entity.id) rule('scene_document_scope', 'invalid_input');
  }
  const access = mode === 'unattributed' ? null : await accessContext(ctx);
  const worker = behalf ? required(await people(ctx).employment(ctx, { relationshipId: behalf }), 'relationship') : null;
  const manager = behalf && mode !== 'health' ? (await people(ctx).managerOf(ctx, { relationshipId: behalf, on: date })).relationshipId : null;
  if (worker && (worker.legalEntityId !== entity.id || (mode !== 'health' && (!manager || !access?.relationshipIds.includes(manager))))) rule('report_on_behalf_scope', 'no_access');
  const eligibleGroups = await ctx.tx.select({ id: safetyGroup.id }).from(safetyGroup).where(and(tenant(ctx, safetyGroup), eq(safetyGroup.establishmentId, establishment.id)));
  const groupVersions: Id[] = [];
  for (const group of eligibleGroups) {
    const id = await publishedOn(ctx, group.id, on);
    if (!id) continue;
    if (input.environmentId) {
      const [version] = await ctx.tx.select().from(safetyGroupVersion).where(and(tenant(ctx, safetyGroupVersion), eq(safetyGroupVersion.id, id)));
      if (!version?.environmentIds.includes(input.environmentId)) continue;
    }
    groupVersions.push(id);
  }
  const [row] = await ctx.tx.insert(t).values({
    organizationId: ctx.organization.id, legalEntityId: entity.id, establishmentId: establishment.id, environmentId: input.environmentId,
    reportedAs: input.reportedAs, kind: mode === 'health' ? 'occupational_disease' : null, on, occurredAt: input.occurredAt, endedAt: input.endedAt,
    discoveredOn: input.discoveredOn ?? date, reportedAt: now, place: input.place?.trim(), account, measures: input.measures?.trim(),
    sceneDocuments: input.sceneDocuments ?? [], groupVersions, parties: mode === 'health' && behalf ? [{ relationshipId: behalf, role: 'worker', injured: true }] : [], witnesses: [],
    managerRelationshipId: manager, state: 'reported', version: 1,
  }).returning();
  const record = row!;
  const [reporter] = mode === 'named' && access?.userId ? await ctx.tx.insert(reporters).values({ organizationId: ctx.organization.id, occurrenceId: record.id, userId: access.userId, personId: access.personId, onBehalfOf: behalf }).returning() : [];
  await recordAuditEvent(ctx, {
    action: 'safety.occurrence.reported', subject: subject(record), ...(mode === 'unattributed' ? { actor: null } : {}),
    changes: [{ table: t, id: record.id, fields: [t.state] }, ...(reporter ? [{ table: reporters, id: reporter.id, fields: [reporters.occurrenceId] }] : [])],
  });
  await publish(ctx, occurrenceReported, { subject: subject(record), legalEntityId: entity.id, data: {} });
  return receipt(record);
}

export const reportOccurrence = defineCommand('safety.reportOccurrence', (ctx, input: ReportInput) => fileReport(ctx, input, 'named'));
export const reportUnattributed = defineCommand('safety.reportUnattributed', (ctx, input: ReportInput) => fileReport(ctx, input, 'unattributed'));
export const reportOnBehalf = defineCommand('safety.reportOnBehalf', (ctx, input: ReportInput & { relationshipId: Id }) => fileReport(ctx, input, 'named', input.relationshipId));
/** For occupational health's work-related case command only; there is no intake route for it. */
export async function recordOccupationalDisease(ctx: CommandContext, input: { establishmentId: Id; relationshipId: Id; on: LocalDate }) {
  if (!ctx.operation.startsWith('occupational-health.')) rule('occupational_health_required', 'no_access');
  return fileReport(ctx, { ...input, reportedAs: null, account: 'Occupational health recognition' }, 'health', input.relationshipId);
}

export const triage = defineCommand('safety.triage', async (ctx, input: {
  id: Id; kind: Kind; consequence: Consequence; potentialSeverity: string; codes?: Record<string, string>; parties?: Party[]; witnesses?: Witness[];
}) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (row.state !== 'reported') rule('occurrence_not_reported');
  if (!kinds.includes(input.kind) || !consequences.includes(input.consequence)) rule('occurrence_classification', 'invalid_input');
  if ((input.kind === 'occupational_disease') !== (row.kind === 'occupational_disease')) rule('occupational_health_required');
  const parties = input.parties ?? row.parties;
  const witnesses = input.witnesses ?? row.witnesses;
  if (row.kind === 'occupational_disease' && (input.parties || input.witnesses)) rule('occupational_health_subject_fixed');
  for (const party of parties) {
    if (Boolean(party.relationshipId) === Boolean(party.stub) || (party.injury && !party.injured)) rule('occurrence_party', 'invalid_input');
    if (party.relationshipId) required(await people(ctx).employment(ctx, { relationshipId: party.relationshipId }), 'relationship');
    if (party.stub) nonblank(party.stub.name, 'third_party_name');
  }
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const injured = parties.some(party => party.injured);
  if (injured !== (input.consequence !== 'none')) rule('consequence_injury_mismatch', 'invalid_input');
  const investigationNeed = portFor(entity, occurrencePack, row.on).investigationRequired({ kind: input.kind, consequence: input.consequence, injured });
  const accidentDeadline = await startAccidentDeadline(ctx, { ...row, kind: input.kind, consequence: input.consequence, parties });
  return receipt(await updateOccurrence(ctx, row, { kind: input.kind, consequence: input.consequence, potentialSeverity: nonblank(input.potentialSeverity, 'potential_severity'), codes: input.codes, parties, witnesses, investigationNeed, accidentDeadline, state: 'triaged' }, 'triaged'));
});

export const dismiss = defineCommand('safety.dismiss', async (ctx, input: { id: Id; reason: string }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (row.state !== 'reported') rule('occurrence_not_reported');
  return receipt(await updateOccurrence(ctx, row, { state: 'dismissed', resolution: nonblank(input.reason, 'dismissal_reason') }, 'dismissed'));
});

export const markDuplicate = defineCommand('safety.markDuplicate', async (ctx, input: { id: Id; duplicateOf: Id }) => {
  if (input.id === input.duplicateOf) rule('occurrence_duplicate_self', 'invalid_input');
  const row = await reachedOccurrence(ctx, input.id, true);
  ctx.expectVersion(row.version);
  const target = await reachedOccurrence(ctx, input.duplicateOf);
  if (row.state !== 'reported' || target.legalEntityId !== row.legalEntityId || !['triaged', 'closed'].includes(target.state) || target.kind === 'occupational_disease') rule('occurrence_duplicate_target');
  return receipt(await updateOccurrence(ctx, row, { state: 'duplicate', duplicateOf: target.id }, 'marked_duplicate'));
});

export const closeOccurrence = defineCommand('safety.closeOccurrence', async (ctx, input: { id: Id }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (row.state !== 'triaged') rule('occurrence_not_triaged');
  if (await pendingReportability(ctx, row)) rule('reportability_pending');
  const [investigation] = await ctx.tx.select().from(safetyInvestigation).where(and(tenant(ctx, safetyInvestigation), eq(safetyInvestigation.occurrenceId, row.id)));
  if (!investigation?.closedAt) rule('investigation_pending');
  const updated = await updateOccurrence(ctx, row, { state: 'closed' }, 'closed');
  await publish(ctx, occurrenceClosed, { subject: subject(row), legalEntityId: row.legalEntityId, data: {} });
  return receipt(updated);
});

export async function reporterOf(ctx: OperationContext, id: Id) {
  return (await ctx.tx.select().from(reporters).where(and(tenant(ctx, reporters), eq(reporters.occurrenceId, id))))[0];
}

export const occurrences = defineQuery('safety.occurrences', async (ctx, input: { role: Reader; id?: Id }) => {
  const { role } = input;
  const capability = role === 'triager' || role === 'investigator'
    ? OCCURRENCES
    : role === 'committee' ? 'huvela.safety.committee_view' : role === 'hr' ? 'huvela.safety.view' : role === 'manager' ? 'huvela.team.use' : 'huvela.self.use';
  permission(ctx, capability);
  const access = await accessContext(ctx);
  const structural = role === 'triager' || role === 'investigator' || role === 'committee' || role === 'hr';
  const scopes = structural && ctx.actor.kind !== 'machine' ? await scopesOf(ctx, { capability }) : null;
  const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t), ne(t.state, 'referred'), input.id ? eq(t.id, input.id) : undefined, scopes?.where({ legalEntity: t.legalEntityId }))).orderBy(desc(t.reportedAt), t.id);
  const result = [];
  for (const row of rows) {
    const grants = scopes?.scopes.filter(s => s.unitIds === null && (s.legalEntityIds === null || s.legalEntityIds.includes(row.legalEntityId))) ?? [];
    const employment = grants.find(s => access.grants.some(g => g.id === s.grantId && g.dataClasses.includes('employment')));
    const health = grants.find(s => access.grants.some(g => g.id === s.grantId && g.dataClasses.includes('employment') && g.dataClasses.includes('health_occupational')));
    if (structural && ctx.actor.kind !== 'machine' && !employment) continue;
    const sensitive = ctx.actor.kind === 'machine' || Boolean(health && ctx.can('huvela.health_occupational.read'));
    const grant = sensitive ? health ?? employment : employment;
    const staff = role === 'triager' || role === 'investigator';
    const injuredSelf = row.parties.some(p => p.injured && p.relationshipId && access.relationshipIds.includes(p.relationshipId));
    if (row.kind === 'occupational_disease' && role !== 'triager' && !(role === 'injured' && injuredSelf)) continue;
    let reporter;
    if (role === 'triager' || role === 'reporter' || role === 'involved') reporter = await reporterOf(ctx, row.id);
    const author = Boolean(reporter && reporter.userId === access.userId);
    if (role === 'reporter' && !author) continue;
    if (role === 'injured' && !injuredSelf) continue;
    if (role === 'involved' && !(reporter?.onBehalfOf && access.relationshipIds.includes(reporter.onBehalfOf)) && !row.parties.some(p => p.relationshipId && access.relationshipIds.includes(p.relationshipId))) continue;
    if (role === 'manager') {
      const partyIds = row.parties.flatMap(p => p.relationshipId ? [p.relationshipId] : []);
      const line = await Promise.all(partyIds.map(relationshipId => people(ctx).managerOf(ctx, { relationshipId, on: access.today })));
      if (!(row.managerRelationshipId && access.relationshipIds.includes(row.managerRelationshipId)) && !line.some(m => m.relationshipId && access.relationshipIds.includes(m.relationshipId))) continue;
    }
    const { organizationId: _organization, managerRelationshipId: _manager, createdAt: _created, accidentDeadline: _deadline, consequence, codes, ...publicRow } = row;
    const projection = projectOccurrence(publicRow, role, [...access.relationshipIds], sensitive, author);
    const [investigation] = staff || role === 'committee' ? await ctx.tx.select().from(safetyInvestigation).where(and(tenant(ctx, safetyInvestigation), eq(safetyInvestigation.occurrenceId, row.id))) : [];
    const causes = investigation ? await ctx.tx.select({ cause: safetyCause.cause }).from(safetyCause).where(and(tenant(ctx, safetyCause), eq(safetyCause.investigationId, investigation.id))) : [];
    await writeAccessLog(ctx, { allowedBy: grant ? { grantId: grant.grantId } : { rule: 'safety.occurrence_projection' }, access: 'read', dataClasses: sensitive || injuredSelf ? ['employment', 'health_occupational'] : ['employment'], subjects: { kind: occurrenceKind, ids: [row.id] }, logAllClasses: true });
    result.push({ ...projection, ...(staff && sensitive ? { consequence, codes } : {}),
      ...(role === 'triager' && reporter ? { reporter: { personId: reporter.personId, onBehalfOf: reporter.onBehalfOf, userId: reporter.userId } } : {}),
      ...(staff && investigation ? { investigation, causes: causes.map(c => c.cause) } : {}),
      ...(role === 'committee' && investigation?.conclusion ? { conclusion: investigation.conclusion, failedBarriers: causes.map(c => c.cause.barrier) } : {}),
    });
    if (result.length === 200) break;
  }
  return result;
});
