import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { calendarOfEstablishment, deadline } from '../../../kernel/calendar';
import { packFor, portFor } from '../../../kernel/country';
import { getDocument } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { nonblank, OCCURRENCES, reachedOccurrence, type Occurrence } from './records';
import { clinicalSectionOf, occurrencePack, type AccidentDeadline, type Reportability } from './ports';
import { type AccidentReportKind, safetyAccidentReport as reports, safetyReportabilityDecision as decisions, safetyReportDelivery as deliveries } from './schema';
import { required, rule, tenant } from '../exposure/store';

const DECIDE = 'huvela.safety.accident_reports_decide';
export const accidentReportKind = defineSubjectKind('safety_accident_report');
export const accidentReportRecorded = defineEventType('safety.accidentReport.recorded.v1', z.object({}));
export const accidentReceiptRecorded = defineEventType('safety.accidentReport.receiptRecorded.v1', z.object({}));
export const timeAwayIndicated = defineEventType('safety.accident.timeAwayIndicated.v1', z.object({ relationshipId: z.uuid() }));
type Report = typeof reports.$inferSelect;
type Scope = Pick<Report, 'occurrenceId' | 'relationshipId'>;
const subject = (row: Report) => ({ kind: accidentReportKind, id: row.id, legalEntityId: row.legalEntityId });
const view = (row: Report) => ({ id: row.id, kind: row.kind, initialReportId: row.initialReportId, state: row.state, dueOn: row.dueOn, version: row.version });
const forParty = (t: typeof reports | typeof decisions, ctx: OperationContext, { occurrenceId, relationshipId }: Scope) => and(tenant(ctx, t), eq(t.occurrenceId, occurrenceId), eq(t.relationshipId, relationshipId));

export async function accidentRules(ctx: OperationContext, occurrence: Occurrence) {
  const entity = await getLegalEntity(ctx, { id: occurrence.legalEntityId });
  return { rules: portFor(entity, occurrencePack, occurrence.on).accident, packRelease: packFor(entity).release };
}

export async function deadlineOfAccident(ctx: OperationContext, occurrence: Occurrence, at: Instant, death: boolean): Promise<AccidentDeadline> {
  const { rules, packRelease } = await accidentRules(ctx, occurrence);
  if (!rules) rule('accident_reports_unsupported');
  const calendar = await calendarOfEstablishment(ctx, { establishmentId: occurrence.establishmentId, on: occurrence.on });
  const anchor = Instant.inZone(at, calendar.timeZone).date;
  const terms = rules.deadline(at, death);
  const pin = { anchor, packRelease, ruleVersion: rules.version, source: rules.source };
  if ('immediate' in terms) return { ...pin, at: terms.immediate, on: anchor, calendar: [], organizationDays: [] };
  const result = await deadline(ctx, { calendar, anchor, rule: { kind: 'relative', amount: terms.businessDays, unit: 'business_days', direction: 'after', dayKind: 'labour' } });
  if (result.status !== 'found') rule('accident_calendar_unavailable');
  return { ...pin, at: Instant.startOfDay(LocalDate.addDays(result.date, 1), calendar.timeZone), on: result.date, calendar: result.versions, organizationDays: result.organizationDays };
}

async function authorizeParty(ctx: OperationContext, capability: typeof DECIDE | typeof OCCURRENCES, row: { relationshipId: Id; personId: Id; legalEntityId: Id }) {
  if (ctx.actor.kind === 'machine' && !ctx.actor.actsAsUserId && ctx.actor.principalId.startsWith('job:')) return;
  await authorize(ctx, { capability, subject: row, classes: ['health_occupational'] });
}

async function reportParty(ctx: OperationContext, input: Scope, capability: typeof DECIDE | typeof OCCURRENCES) {
  const row = await reachedOccurrence(ctx, input.occurrenceId, true);
  if (row.state !== 'triaged' && row.state !== 'closed') rule('occurrence_not_triaged');
  const party = row.parties.find(p => p.injured && p.relationshipId === input.relationshipId);
  if (!party) rule('injured_party_required');
  const worker = required(await people(ctx).employment(ctx, { relationshipId: input.relationshipId }), 'relationship');
  if (worker.legalEntityId !== row.legalEntityId) rule('accident_employer_mismatch');
  const reach = { personId: worker.personId, relationshipId: input.relationshipId, legalEntityId: row.legalEntityId };
  await authorizeParty(ctx, capability, reach);
  const { rules } = await accidentRules(ctx, row);
  if (!rules || !(await covered(ctx, row, input.relationshipId, rules))) rule('accident_reports_unsupported');
  const history = await ctx.tx.select().from(decisions).where(forParty(decisions, ctx, input)).orderBy(desc(decisions.revision));
  return { row, reach, rules, party, previous: history[0] };
}

export async function covered(ctx: OperationContext, row: Occurrence, relationshipId: Id, rules: NonNullable<Awaited<ReturnType<typeof accidentRules>>['rules']>) {
  const [facts] = await people(ctx).relationshipFacts(ctx, { on: row.on, relationshipIds: [relationshipId] });
  return Boolean(facts && facts.legalEntityId === row.legalEntityId && rules.covers(facts.kind));
}

export async function pendingReportability(ctx: OperationContext, row: Occurrence) {
  const { rules } = await accidentRules(ctx, row);
  if (!rules) return false;
  for (const party of row.parties) {
    if (!party.injured || !party.relationshipId) continue;
    if (!(await covered(ctx, row, party.relationshipId, rules))) continue;
    const [latest] = await ctx.tx.select({ decision: decisions.decision }).from(decisions).where(forParty(decisions, ctx, { occurrenceId: row.id, relationshipId: party.relationshipId })).orderBy(desc(decisions.revision)).limit(1);
    if (!latest || latest.decision === 'undetermined') return true;
  }
  return false;
}

export const decideReportability = defineCommand('safety.decideReportability', async (ctx, input: Scope & { decision: Reportability; basis: string }) => {
  const { reach, rules, previous } = await reportParty(ctx, input, DECIDE);
  ctx.expectVersion(previous?.revision ?? 0);
  if (!Object.hasOwn(rules.bases, input.basis) || rules.bases[input.basis] !== input.decision) rule('accident_reportability_basis', 'invalid_input');
  const actor = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
  const [decision] = await ctx.tx.insert(decisions).values({ ...reach, occurrenceId: input.occurrenceId, organizationId: ctx.organization.id, decision: input.decision, basis: input.basis, ruleVersion: rules.version, decidedBy: actor, supersedesId: previous?.id, revision: (previous?.revision ?? 0) + 1 }).returning();
  await recordAuditEvent(ctx, { action: 'safety.accident_reportability.decided', subject: { kind: accidentReportKind, id: decision!.id, legalEntityId: reach.legalEntityId }, changes: [{ table: decisions, id: decision!.id, fields: [decisions.decision, decisions.basis, decisions.revision] }] });
  return { id: decision!.id, version: decision!.revision, decision: decision!.decision };
});

export const draftAccidentReport = defineCommand('safety.draftAccidentReport', async (ctx, input: Scope & { kind: AccidentReportKind; at?: Instant; codes?: Record<string, string>; timeAway?: boolean }) => {
  const { row, reach, rules, previous, party } = await reportParty(ctx, input, OCCURRENCES);
  if (previous?.decision !== 'reportable') rule('accident_reportable_decision_required');
  if (!['initial', 'reopening', 'death'].includes(input.kind)) rule('accident_report_kind', 'invalid_input');
  const existing = await ctx.tx.select().from(reports).where(forParty(reports, ctx, input));
  const initial = existing.find(report => report.kind === 'initial');
  if (input.kind === 'initial' ? initial : initial?.state !== 'receipt_recorded' || existing.some(report => report.kind === 'death' || (report.state !== 'receipt_recorded' && report.state !== 'rejected'))) rule('accident_report_chain');
  const calendar = await calendarOfEstablishment(ctx, { establishmentId: row.establishmentId, on: row.on });
  const at = input.kind === 'initial' ? row.occurredAt ?? (row.kind === 'occupational_disease' ? Instant.startOfDay(row.discoveredOn, calendar.timeZone) : null) : input.at;
  if (!at || at > ctx.clock.now() || (initial && (at < initial.at || existing.some(report => at < report.at)))) rule('accident_report_fact_time', 'invalid_input');
  const due = await deadlineOfAccident(ctx, row, at, input.kind === 'death' || (input.kind === 'initial' && row.consequence === 'fatal'));
  const codes = rules.codedFacts({ ...row.codes, ...party.injury, ...input.codes });
  if (!codes) rule('accident_report_codes', 'invalid_input');
  const [report] = await ctx.tx.insert(reports).values({ ...reach, organizationId: ctx.organization.id, occurrenceId: row.id, decisionId: previous.id, kind: input.kind, initialReportId: initial?.id, at, dueOn: due.on, deadline: due, codes, state: 'draft', timeAway: input.timeAway ?? false, version: 1 }).returning();
  await auditReport(ctx, report!, 'drafted');
  return view(report!);
});

async function auditReport(ctx: CommandContext, row: Report, verb: string) {
  await recordAuditEvent(ctx, { action: `safety.accident_report.${verb}`, subject: subject(row), changes: [{ table: reports, id: row.id, fields: [reports.state, reports.version] }] });
}

async function lockReport(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(reports).where(and(tenant(ctx, reports), eq(reports.id, id))).for('update');
  const report = required(row, 'accident_report');
  await authorizeParty(ctx, OCCURRENCES, report);
  ctx.expectVersion(report.version);
  return report;
}

async function change(ctx: CommandContext, row: Report, patch: Partial<typeof reports.$inferInsert>, verb: string) {
  const [updated] = await ctx.tx.update(reports).set({ ...patch, version: row.version + 1 }).where(and(tenant(ctx, reports), eq(reports.id, row.id))).returning();
  await auditReport(ctx, updated!, verb);
  return updated!;
}

export const markReady = defineCommand('safety.markAccidentReportReady', async (ctx, input: { id: Id }) => {
  const row = await lockReport(ctx, input.id);
  if (row.state !== 'draft') rule('accident_report_not_draft');
  await change(ctx, row, { state: 'ready' }, 'ready');
  await publish(ctx, accidentReportRecorded, { subject: subject(row), legalEntityId: row.legalEntityId, data: {} });
  if (row.timeAway && !row.absenceId) await publish(ctx, timeAwayIndicated, { subject: subject(row), legalEntityId: row.legalEntityId, data: { relationshipId: row.relationshipId } });
  return view({ ...row, state: 'ready', version: row.version + 1 });
});

export const handOver = defineCommand('safety.handOverAccidentReport', async (ctx, input: { id: Id; packageReference: string }) => {
  const row = await lockReport(ctx, input.id);
  if (row.state !== 'ready') rule('accident_report_not_ready');
  return view(await change(ctx, row, { state: 'handed_over', packageReference: nonblank(input.packageReference, 'accident_package_required') }, 'handed_over'));
});

export const recordReceipt = defineCommand('safety.recordAccidentReportReceipt', async (ctx, input: { id: Id } & ({ receipt: string; rejection?: never } | { receipt?: never; rejection: string })) => {
  const row = await lockReport(ctx, input.id);
  if (row.state !== 'handed_over') rule('accident_report_not_handed_over');
  if (input.receipt === undefined) return view(await change(ctx, row, { state: 'rejected', rejection: nonblank(input.rejection, 'accident_rejection_required') }, 'rejected'));
  const updated = await change(ctx, row, { state: 'receipt_recorded', receipt: nonblank(input.receipt, 'accident_receipt_required') }, 'receipt_recorded');
  await publish(ctx, accidentReceiptRecorded, { subject: subject(row), legalEntityId: row.legalEntityId, data: {} });
  return view(updated);
});

export const recordDelivery = defineCommand('safety.recordAccidentReportDelivery', async (ctx, input: { id: Id; role: 'worker' | 'dependant' | 'union' | 'authority'; name: string; channel: 'paper' | 'post' | 'secure_digital'; on: LocalDate; evidenceId: Id }) => {
  const row = await lockReport(ctx, input.id);
  if (row.state === 'draft' || row.state === 'rejected') rule('accident_copy_not_deliverable');
  if (!['worker', 'dependant', 'union', 'authority'].includes(input.role) || !['paper', 'post', 'secure_digital'].includes(input.channel)) rule('accident_delivery_recipient', 'invalid_input');
  const evidence = await getDocument(ctx, { id: input.evidenceId });
  if (evidence.legalEntityId !== row.legalEntityId || evidence.dataClass === 'health_clinical' || (evidence.relationshipId && evidence.relationshipId !== row.relationshipId)) rule('accident_delivery_evidence', 'invalid_input');
  const [delivery] = await ctx.tx.insert(deliveries).values({ organizationId: ctx.organization.id, reportId: row.id, role: input.role, name: nonblank(input.name, 'accident_recipient_required'), channel: input.channel, on: input.on, evidenceId: input.evidenceId }).returning();
  await recordAuditEvent(ctx, { action: 'safety.accident_report.copy_delivered', subject: subject(row), changes: [{ table: deliveries, id: delivery!.id, fields: [deliveries.role, deliveries.on, deliveries.evidenceId] }] });
  return { id: delivery!.id };
});

export const linkAbsence = defineCommand('safety.linkAccidentAbsence', async (ctx, input: { id: Id; relationshipId: Id; absenceId: Id }) => {
  const row = await lockReport(ctx, input.id);
  if (row.relationshipId !== input.relationshipId || (row.absenceId && row.absenceId !== input.absenceId)) rule('accident_absence_scope', 'invalid_input');
  return view(await change(ctx, row, { absenceId: input.absenceId }, 'absence_linked'));
});

const reportReach = { person: reports.personId, relationship: reports.relationshipId, legalEntity: reports.legalEntityId };
async function visibleReports(ctx: OperationContext, input: { occurrenceId?: Id; relationshipId?: Id; absenceId?: Id; id?: Id }) {
  return readWithAccess(ctx, { capability: OCCURRENCES, subjectKind: accidentReportKind, subject: reportReach, tables: [reports], query: ({ where, select }) => ctx.tx.select({ ...select, id: reports.id, occurrenceId: reports.occurrenceId, relationshipId: reports.relationshipId, kind: reports.kind, initialReportId: reports.initialReportId, state: reports.state, dueOn: reports.dueOn, deadline: reports.deadline, version: reports.version, receipt: reports.receipt, codes: reports.codes }).from(reports).where(and(tenant(ctx, reports), where, input.id ? eq(reports.id, input.id) : undefined, input.occurrenceId ? eq(reports.occurrenceId, input.occurrenceId) : undefined, input.relationshipId ? eq(reports.relationshipId, input.relationshipId) : undefined, input.absenceId ? eq(reports.absenceId, input.absenceId) : undefined)) });
}

export const accidentReports = defineQuery('safety.accidentReports', async (ctx, input: { occurrenceId?: Id; relationshipId?: Id; id?: Id }) => {
  const rows = await visibleReports(ctx, input);
  const result = [];
  for (const row of rows) {
    if (!row.relationshipId || !row.occurrenceId) continue;
    result.push({ ...row, clinicalSection: await clinicalSectionOf(ctx, row.id), decisions: await readDecisions(ctx, { occurrenceId: row.occurrenceId, relationshipId: row.relationshipId }, OCCURRENCES) });
  }
  return result;
});

export const accidentReportFor = defineQuery('safety.accidentReportFor', async (ctx, input: { relationshipId: Id; absenceId: Id }) => {
  const [row] = await visibleReports(ctx, input);
  return row?.relationshipId ? { id: row.id, kind: row.kind, state: row.state, receipt: row.receipt ?? null } : null;
});

async function readDecisions(ctx: OperationContext, input: Scope, capability: typeof OCCURRENCES | 'huvela.self.use') {
  return readWithAccess(ctx, { capability, selfOnly: capability === 'huvela.self.use', subjectKind: accidentReportKind, subject: { person: decisions.personId, relationship: decisions.relationshipId, legalEntity: decisions.legalEntityId }, tables: [decisions], query: ({ where, select }) => ctx.tx.select({ ...select, id: decisions.id, decision: decisions.decision, basis: decisions.basis, supersedesId: decisions.supersedesId, decidedAt: decisions.createdAt }).from(decisions).where(and(forParty(decisions, ctx, input), where)).orderBy(desc(decisions.revision)) });
}

export const reportabilityDecisions = defineQuery('safety.reportabilityDecisions', (ctx, input: Scope & { self?: boolean }) => readDecisions(ctx, input, input.self ? 'huvela.self.use' : OCCURRENCES));

/** Clinical ownership is resolved by report ID; this reference is not a clinical projection. */
export async function accidentReportSubject(ctx: OperationContext, input: { reportId: Id }) {
  const [row] = await ctx.tx.select({ relationshipId: reports.relationshipId, personId: reports.personId, legalEntityId: reports.legalEntityId }).from(reports).where(and(tenant(ctx, reports), eq(reports.id, input.reportId)));
  return required(row, 'accident_report');
}

export async function accidentFilingFacts(ctx: OperationContext, input: { reportId: Id }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) rule('accident_filing_system_only', 'no_access');
  const [row] = await ctx.tx.select().from(reports).where(and(tenant(ctx, reports), eq(reports.id, input.reportId)));
  if (!row || row.state === 'draft') return null;
  await writeAccessLog(ctx, { allowedBy: { rule: 'safety.accident_filing' }, access: 'read', dataClasses: ['health_occupational', 'employment'], subjects: { kind: accidentReportKind, ids: [row.id] }, logAllClasses: true });
  return { kind: row.kind, at: row.at, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, codes: row.codes, deadline: row.deadline, initialReportId: row.initialReportId, receipt: row.receipt };
}
