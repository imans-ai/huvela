import { and, desc, eq } from 'drizzle-orm';
import { covers, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { UNKNOWN, people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { equityReportingPort } from './ports';
import { EQUITY_ANSWERS, type EquityAnswer, compensationEquityQuestionnaireAnswer as answer, compensationEquityReportCycle as cycle } from './schema';

export const EQUITY_RUN = 'huvela.pay_equity.run';
export const equityReportCycleKind = defineSubjectKind('compensation_equity_report_cycle');
type Cycle = typeof cycle.$inferSelect;
type Answer = typeof answer.$inferSelect;
type CycleView = Omit<Cycle, 'organizationId'> & { questionnaire: Pick<Answer, 'answers' | 'submittedOn' | 'revision'> | null };

export const equityError = (rule: string) => new HuvelaError('domain_rule_violated', {
  i18nKey: `huvela.compensation.equity.errors.${rule}`, details: { rule }, message: `compensation equity: ${rule}`,
});

const subject = (row: Pick<Cycle, 'id' | 'legalEntityId'>) => ({ kind: equityReportCycleKind, id: row.id, legalEntityId: row.legalEntityId });
const tenant = (ctx: OperationContext) => eq(cycle.organizationId, ctx.organization.id);

export async function requireReportingScope(ctx: OperationContext, legalEntityId: Id): Promise<void> {
  const { scopes } = await scopesOf(ctx, { capability: EQUITY_RUN });
  if (!scopes.some(scope => scope.unitIds === null && (scope.legalEntityIds === null || scope.legalEntityIds.includes(legalEntityId)))) {
    throw new HuvelaError('no_access', { message: 'A Grant over the entire Legal Entity is required' });
  }
}

export async function readCycle(ctx: OperationContext, id: Id, lock = false): Promise<Cycle> {
  const scopes = await scopesOf(ctx, { capability: EQUITY_RUN });
  const query = ctx.tx.select().from(cycle)
    .where(and(tenant(ctx), eq(cycle.id, id), scopes.where({ legalEntity: cycle.legalEntityId }))).limit(1);
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: equityReportCycleKind } });
  return row;
}

async function view(ctx: OperationContext, row: Cycle): Promise<CycleView> {
  const [questionnaire] = await ctx.tx.select({ answers: answer.answers, submittedOn: answer.submittedOn, revision: answer.revision })
    .from(answer).where(and(eq(answer.organizationId, ctx.organization.id), eq(answer.cycleId, row.id)))
    .orderBy(desc(answer.revision)).limit(1);
  const { organizationId: _organization, ...record } = row;
  return { ...record, questionnaire: questionnaire ?? null };
}

export const reportCycle = defineQuery('compensation.reportCycle', async (ctx, input: { cycleId: Id }): Promise<CycleView> =>
  view(ctx, await readCycle(ctx, input.cycleId)));

export const reportCycles = defineQuery('compensation.reportCycles', async (ctx, _input: Record<string, never>) => {
  const scopes = await scopesOf(ctx, { capability: EQUITY_RUN });
  return ctx.tx.select({ id: cycle.id, period: cycle.period, eligibility: cycle.eligibility, establishmentId: cycle.establishmentId })
    .from(cycle).where(and(tenant(ctx), scopes.where({ legalEntity: cycle.legalEntityId }))).orderBy(desc(cycle.period), desc(cycle.id)).limit(100);
});

/** The reporting owner's aggregate status, without questionnaire answers or evidence documents. */
export const reportingCycleStatus = defineQuery('compensation.reportingCycleStatus', async (ctx, input: { establishmentId: Id; on: LocalDate }) => {
  const establishment = await getEstablishment(ctx, { id: input.establishmentId, on: input.on });
  if (!await covers(ctx, { capability: EQUITY_RUN, scope: { legalEntityIds: [establishment.legalEntityId] }, classes: [] })) throw new HuvelaError('no_access');
  if (capability(establishment, equityReportingPort, input.on).level === 'unsupported') return { status: 'unsupported' } as const;
  const period = periodOf(input.on);
  const [row] = await ctx.tx.select().from(cycle).where(and(tenant(ctx), eq(cycle.establishmentId, establishment.id), eq(cycle.period, period))).limit(1);
  if (!row) return { status: 'needs_review' } as const;
  return { status: row.eligibility.state === 'not_required' ? 'not_applicable' : row.eligibility.state === 'needs_review' ? 'needs_review' : 'available',
    cycleId: row.id, period: row.period, eligibility: row.eligibility.state,
    publication: row.publication && row.publication.publishedOn <= input.on ? 'published' : row.report && row.report.receivedOn <= input.on ? 'received' : 'pending',
  } as const;
});

const periodOf = (on: LocalDate) => `${on.substring(0, 4)}-h${on.substring(5, 7) <= '06' ? 1 : 2}`;

export const openReportCycle = defineCommand('compensation.openReportCycle', async (ctx, input: {
  establishmentId: Id; on: LocalDate; voluntary?: boolean; newId?: Id;
}): Promise<CycleView> => {
  const on = LocalDate.parse(input.on);
  const establishment = await getEstablishment(ctx, { id: input.establishmentId, on });
  await requireReportingScope(ctx, establishment.legalEntityId);
  const pack = portFor(establishment, equityReportingPort, on);
  const calendar = pack.calendar(on);
  const questionnaire = pack.questionnaire(on);
  if (calendar.status !== 'found' || questionnaire.status !== 'found') throw equityError('dataset_unavailable');
  const facts = await people(ctx).relationshipFacts(ctx, {
    on: LocalDate.parse(calendar.content.referenceOn), predicates: [{ kind: 'legal_entity', values: [establishment.legalEntityId] }],
  });
  const eligibility = pack.eligibility(establishment.id, facts.map(fact => ({
    kind: fact.kind, workerCategory: fact.workerCategory === UNKNOWN ? null : fact.workerCategory,
    establishment: fact.establishmentId === UNKNOWN ? null : fact.establishmentId,
  })));
  if (eligibility.state !== 'required' && !input.voluntary) throw equityError('voluntary_required');
  const period = periodOf(on);
  const [row] = await ctx.tx.insert(cycle).values({
    ...(input.newId ? { id: input.newId } : {}), organizationId: ctx.organization.id, legalEntityId: establishment.legalEntityId,
    establishmentId: establishment.id, period, eligibility,
    voluntary: eligibility.state !== 'required', calendar: calendar.content, calendarPin: calendar.pin, questionnairePin: questionnaire.pin,
    questions: questionnaire.content.questions,
  }).onConflictDoNothing({ target: [cycle.organizationId, cycle.establishmentId, cycle.period] }).returning();
  if (!row) throw equityError('cycle_exists');
  await recordAuditEvent(ctx, { action: 'compensation.equity_report.opened', subject: subject(row), changes: [{ table: cycle, id: row.id, fields: [cycle.period, cycle.eligibility, cycle.calendarPin, cycle.questionnairePin] }] });
  return view(ctx, row);
});

function attestor(ctx: CommandContext): string {
  if (ctx.actor.kind !== 'user') throw equityError('human_confirmation_required');
  return ctx.actor.userId;
}

export function evidenceDate(ctx: OperationContext, value: LocalDate): LocalDate {
  const date = LocalDate.parse(value);
  if (date > today(ctx.clock, TimeZone.utc)) throw equityError('future_evidence');
  return date;
}

export const recordQuestionnaire = defineCommand('compensation.recordQuestionnaire', async (ctx, input: {
  cycleId: Id; answers: Readonly<Record<string, EquityAnswer>>; submittedOn: LocalDate | null;
}): Promise<CycleView> => {
  const row = await readCycle(ctx, input.cycleId, true);
  ctx.expectVersion(row.version);
  const prior = (await view(ctx, row)).questionnaire;
  if (prior?.submittedOn) throw equityError('questionnaire_submitted');
  const entries = Object.entries(input.answers);
  if (entries.length !== row.questions.length || entries.some(([key, value]) => !row.questions.includes(key) || !EQUITY_ANSWERS.includes(value))) {
    throw equityError('questionnaire_answers');
  }
  const [saved] = await ctx.tx.insert(answer).values({
    organizationId: ctx.organization.id, cycleId: row.id, revision: (prior?.revision ?? 0) + 1,
    submittedOn: input.submittedOn ? evidenceDate(ctx, input.submittedOn) : null, answers: input.answers, attestedBy: attestor(ctx),
  }).returning();
  const updated = await updateCycle(ctx, row, {}, 'questionnaire_recorded');
  await recordAuditEvent(ctx, { action: 'compensation.equity_report.answers_confirmed', subject: subject(row), changes: [{ table: answer, id: saved!.id, fields: [answer.answers, answer.submittedOn] }] });
  return updated;
});

async function updateCycle(ctx: CommandContext, row: Cycle, patch: Partial<Pick<Cycle, 'report' | 'publication'>>, action: string): Promise<CycleView> {
  const [updated] = await ctx.tx.update(cycle).set({ ...patch, version: row.version + 1 })
    .where(and(tenant(ctx), eq(cycle.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: `compensation.equity_report.${action}`, subject: subject(row), changes: [{
    table: cycle, id: row.id, fields: [cycle.version, ...(patch.report ? [cycle.report] : []), ...(patch.publication ? [cycle.publication] : [])],
  }] });
  return view(ctx, updated!);
}

export async function evidence(ctx: OperationContext, row: Cycle, documentId: Id) {
  const document = await getDocument(ctx, { id: documentId });
  if (document.legalEntityId !== row.legalEntityId || document.personId || document.relationshipId || !document.current || document.current.origin !== 'upload'
    || document.subject?.kind !== equityReportCycleKind || document.subject.id !== row.id) throw equityError('report_evidence');
  return { documentId, versionId: document.current.id };
}

export const recordReportReceived = defineCommand('compensation.recordReportReceived', async (ctx, input: {
  cycleId: Id; documentId: Id; receivedOn: LocalDate;
}): Promise<CycleView> => {
  const row = await readCycle(ctx, input.cycleId, true);
  ctx.expectVersion(row.version);
  attestor(ctx);
  if (row.report) throw equityError('report_recorded');
  const receivedOn = evidenceDate(ctx, input.receivedOn);
  const document = await evidence(ctx, row, input.documentId);
  return updateCycle(ctx, row, { report: { ...document, receivedOn } }, 'report_received');
});

export const recordPublication = defineCommand('compensation.recordPublication', async (ctx, input: {
  cycleId: Id; evidenceDocumentId: Id; publishedOn: LocalDate; url: string;
}): Promise<CycleView> => {
  const row = await readCycle(ctx, input.cycleId, true);
  ctx.expectVersion(row.version);
  if (!row.report) throw equityError('report_required');
  if (row.publication) throw equityError('publication_recorded');
  const publishedOn = evidenceDate(ctx, input.publishedOn);
  if (publishedOn < row.report.receivedOn) throw equityError('publication_before_receipt');
  const url = URL.canParse(input.url) ? new URL(input.url) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || input.url.length > 2000) throw equityError('publication_url');
  const document = await evidence(ctx, row, input.evidenceDocumentId);
  if (document.documentId === row.report.documentId) throw equityError('report_evidence');
  attestor(ctx); // The audit event records the user attesting to publication.
  return updateCycle(ctx, row, { publication: { ...document, url: url.href, publishedOn } }, 'publication_recorded');
});
