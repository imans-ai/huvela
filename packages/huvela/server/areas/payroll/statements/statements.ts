/**
 * Pay Statements, payment evidence, the close of a run and Statement Questions.
 *
 * - `publishStatements` is the employer's act (`huvela.payroll.publish`, and the documents kernel's
 *   `huvela.documents.manage` over the Person, since each statement becomes a Document): every
 *   `ready` statement of the accepted result, or those named (withheld ones included), is stored as
 *   an issued Document of its kind about the relationship (`payroll_financial`), and its held file
 *   is cleared. An earlier published statement of the same relationship, run and kind is superseded
 *   with the reason given: the new file is the next version of the same Document, and the Person
 *   sees both and which one stands. The Person gets a mandatory, generic notification.
 * - `withholdStatement` keeps one ready statement back, with a reason.
 * - `recordPayment` stores proof of payment (optionally a receipt Document); `waiveEvidence` waives
 *   publication or payment with a reason ("evidence waived", never "paid").
 * - `closeRun` closes a run whose result is accepted and whose publication and payment are complete
 *   or waived; the files still held are cleared.
 * - "My statements": `myStatements`, `myStatement`, `openMyStatement` (a short-lived Read Link the
 *   documents kernel logs), under `huvela.payroll.view_own`, the self rule only, for workers and
 *   former workers. A statement is never visible to its Person before it was published.
 * - Statement Questions: `askStatementQuestion` (`huvela.payroll.ask`), `answerStatementQuestion`
 *   and the list `statementQuestions` (payroll), `closeStatementQuestion` (either). A question
 *   never alters the statement.
 * - `statementDocumentAccess`: the subject authorizer of the statements' Documents:
 *   the Person reads their own published statement without a class Permission; payroll reads
 *   it under `huvela.payroll.view` with `payroll_financial`; nobody reads an unpublished one.
 *
 * Reads go through the access module: payroll holders read the relationships of their Grants; a
 * manager reads nothing of pay.
 */
import { type SQL, and, asc, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type ReadLink, readLink, storeDocument, storeVersion } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import type { Instant, LocalDate } from '../../../kernel/time';
import { type StatementKind, payrollResultFile, payrollResultVersion, payrollStatementMatch } from '../results/schema';
import { namesOf } from '../runs/access';
import { closeBlockers } from '../runs/domain/lifecycle';
import { notFound, refuse } from '../runs/errors';
import { actorId, payrollRunKind } from '../runs/kinds';
import { payrollRun } from '../runs/schema';
import { type RunRow, type RunView, findRun, lockRun, moveRun, runAuditSubject, runView } from '../runs/store';
import { publicationOf, visibleToPerson } from './domain/publication';
import { ASK, PUBLISH, VIEW_OWN, payrollQuestionKind, payrollStatementKind, runClosed, statementsPublished, vacationEvidenceRecorded } from './kinds';
import { questionAnsweredType, statementPublishedType } from './notices';
import { type QuestionState, type StatementState, payrollPaymentEvidence, payrollStatement, payrollStatementQuestion } from './schema';

async function publishVacationEvidence(ctx: CommandContext, run: Awaited<ReturnType<typeof lockRun>>, relationshipId: Id | null, kind: 'payment' | 'receipt', evidenceId: Id) {
  if (run.runKind !== 'vacation' || !relationshipId || relationshipId !== run.relationshipId || !run.triggerRef) return;
  const programming = Id.schema.safeParse(run.triggerRef);
  const raw = run.individualInputs?.absenceIds;
  if (!programming.success || !Array.isArray(raw)) return;
  const ids = raw.flatMap((value: unknown) => {
    const parsed = Id.schema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  if (!ids.length || ids.length !== raw.length) return;
  await publish(ctx, vacationEvidenceRecorded, {
    subject: { kind: payrollRunKind, id: run.id }, legalEntityId: run.legalEntityId,
    data: { programmingId: programming.data, relationshipId, absenceIds: ids, kind, evidenceId },
  });
}

type StatementRow = typeof payrollStatement.$inferSelect;
type QuestionRow = typeof payrollStatementQuestion.$inferSelect;

const statementSubject = { person: payrollStatement.personId, relationship: payrollStatement.relationshipId, legalEntity: payrollStatement.legalEntityId };
const questionSubject = { person: payrollStatementQuestion.personId, relationship: payrollStatementQuestion.relationshipId, legalEntity: payrollStatementQuestion.legalEntityId };

const statementAuditSubject = (row: Pick<StatementRow, 'id' | 'legalEntityId' | 'personId' | 'relationshipId'>) => ({
  kind: payrollStatementKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
});

const questionAuditSubject = (row: Pick<QuestionRow, 'id' | 'legalEntityId' | 'personId' | 'relationshipId'>) => ({
  kind: payrollQuestionKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
});

const aboutPerson = (row: Pick<StatementRow, 'personId' | 'relationshipId' | 'legalEntityId'>) => ({ personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

async function statementsOfRun(ctx: OperationContext, runId: Id): Promise<StatementRow[]> {
  return ctx.tx.select().from(payrollStatement)
    .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.runId, runId)));
}

/** Writes the run's publication and payment facts, bumping its version, with the audit event `payroll.payroll_run.<action>`. */
async function setRunFacts(ctx: CommandContext, run: RunRow, set: Partial<typeof payrollRun.$inferInsert>, action: string, reason?: string): Promise<RunRow> {
  const [updated] = await ctx.tx.update(payrollRun)
    .set({ ...set, version: run.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(payrollRun.organizationId, ctx.organization.id), eq(payrollRun.id, run.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: `payroll.payroll_run.${action}`,
    subject: runAuditSubject(run),
    ...(reason ? { reason } : {}),
    changes: [{ table: payrollRun, id: run.id, fields: [{ column: payrollRun.publication, from: run.publication, to: updated!.publication }, { column: payrollRun.payment, from: run.payment, to: updated!.payment }] }],
  });
  return updated!;
}

async function refreshPublication(ctx: CommandContext, run: RunRow, action: string): Promise<RunRow> {
  const states = (await statementsOfRun(ctx, run.id)).map(row => row.state);
  return setRunFacts(ctx, run, { publication: publicationOf(states, run.publication) }, action);
}

export interface PublishStatementsInput {
  readonly runId: Id;
  /** Only these statements (withheld ones may be named); default every ready statement of the accepted result. */
  readonly statementIds?: readonly Id[] | null;
  /** Required when a statement supersedes one already published: the Person reads it. */
  readonly supersedeReason?: string | null;
}

/** Publishes the run's ready statements as Documents issued for each Person (send the run's version last read). */
export const publishStatements = defineCommand('payroll.publishStatements', async (ctx, input: PublishStatementsInput): Promise<RunView> => {
  let run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  if (run.state !== 'result_accepted') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const [accepted] = await ctx.tx.select({ id: payrollResultVersion.id }).from(payrollResultVersion)
    .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.runId, run.id), eq(payrollResultVersion.state, 'accepted')))
    .limit(1);
  if (!accepted) throw notFound('payroll_result_version');
  const named = input.statementIds ? [...new Set(input.statementIds)] : null;
  if (named?.length === 0) throw refuse('domain_rule_violated', 'nothing_to_publish');
  const candidates = await ctx.tx.select().from(payrollStatement)
    .where(and(
      eq(payrollStatement.organizationId, ctx.organization.id),
      eq(payrollStatement.resultVersionId, accepted.id),
      inArray(payrollStatement.state, named ? ['ready', 'withheld'] : ['ready']),
      named ? inArray(payrollStatement.id, named) : undefined,
    ))
    .orderBy(asc(payrollStatement.id));
  if (candidates.length === 0 || (named && candidates.length !== named.length)) throw refuse('domain_rule_violated', 'nothing_to_publish');
  const supersedeReason = input.supersedeReason?.trim() || null;
  const entity = await getLegalEntity(ctx, { id: run.legalEntityId });
  for (const statement of candidates) {
    await authorize(ctx, { capability: PUBLISH, subject: aboutPerson(statement), classes: ['payroll_financial'] });
    const [held] = await ctx.tx.select({ id: payrollResultFile.id, name: payrollResultFile.fileName, content: payrollResultFile.content })
      .from(payrollStatementMatch)
      .innerJoin(payrollResultFile, and(eq(payrollResultFile.organizationId, payrollStatementMatch.organizationId), eq(payrollResultFile.id, payrollStatementMatch.fileId)))
      .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.id, statement.matchId)))
      .limit(1);
    if (!held?.content) throw refuse('domain_rule_violated', 'statement_file_cleared');
    const file = { name: held.name, content: held.content };
    const earlier = await ctx.tx.select().from(payrollStatement)
      .where(and(
        eq(payrollStatement.organizationId, ctx.organization.id),
        eq(payrollStatement.runId, run.id),
        eq(payrollStatement.relationshipId, statement.relationshipId),
        eq(payrollStatement.kind, statement.kind),
        eq(payrollStatement.state, 'published'),
        ne(payrollStatement.id, statement.id),
      ));
    const previous = earlier.find(row => row.documentId !== null);
    if (previous && !supersedeReason) throw refuse('invalid_input', 'supersede_reason_required', ['supersedeReason']);
    const document = previous?.documentId
      ? await storeVersion(ctx, { documentId: previous.documentId, file, reason: supersedeReason })
      : await storeDocument(ctx, {
          type: statement.kind,
          relationshipId: statement.relationshipId,
          subject: { kind: payrollStatementKind, id: statement.id },
          dataClass: 'payroll_financial',
          title: `${statement.periodKey} · ${entity.displayName}`,
          file,
        });
    for (const old of earlier) {
      await ctx.tx.update(payrollStatement)
        .set({ state: 'superseded', supersededBy: statement.id, supersedeReason, version: old.version + 1 })
        .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, old.id)));
      await recordAuditEvent(ctx, {
        action: 'payroll.payroll_statement.superseded',
        subject: statementAuditSubject(old),
        ...(supersedeReason ? { reason: supersedeReason } : {}),
        changes: [{ table: payrollStatement, id: old.id, fields: [{ column: payrollStatement.state, from: 'published', to: 'superseded' }, payrollStatement.supersededBy] }],
      });
    }
    await ctx.tx.update(payrollStatement)
      .set({
        state: 'published',
        documentId: document.id,
        documentVersionId: document.current?.id ?? null,
        publishedAt: ctx.clock.now(),
        publishedBy: actorId(ctx),
        withheldReason: null,
        version: statement.version + 1,
      })
      .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, statement.id)));
    await ctx.tx.update(payrollResultFile)
      .set({ content: null, clearedAt: ctx.clock.now() })
      .where(and(eq(payrollResultFile.organizationId, ctx.organization.id), eq(payrollResultFile.id, held.id)));
    await recordAuditEvent(ctx, {
      action: 'payroll.payroll_statement.published',
      subject: statementAuditSubject(statement),
      changes: [{ table: payrollStatement, id: statement.id, fields: [{ column: payrollStatement.state, from: statement.state, to: 'published' }, { column: payrollStatement.documentId, to: document.id }] }],
    });
    await emit(ctx, {
      type: statementPublishedType,
      recipients: [{ personId: statement.personId }],
      subject: { kind: payrollStatementKind, id: statement.id, personId: statement.personId, relationshipId: statement.relationshipId, legalEntityId: statement.legalEntityId },
      key: `payroll.statement_published:${statement.id}`,
    });
    if (statement.kind === 'vacation_receipt' && document.current) {
      await publishVacationEvidence(ctx, run, statement.relationshipId, 'receipt', document.current.id);
    }
  }
  run = await refreshPublication(ctx, run, 'statements_published');
  await publish(ctx, statementsPublished, {
    subject: { kind: payrollRunKind, id: run.id },
    data: { runId: run.id, legalEntityId: run.legalEntityId, revision: run.revision, periodKey: run.periodKey, runKind: run.runKind, count: candidates.length, paymentDate: run.paymentDate },
  });
  return runView(run);
});

/** Withholds one ready statement from publication with a reason (send its version last read); naming it later publishes it. */
export const withholdStatement = defineCommand('payroll.withholdStatement', async (ctx, input: { statementId: Id; reason: string }): Promise<{ id: Id; state: StatementState }> => {
  const [statement] = await ctx.tx.select().from(payrollStatement)
    .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, input.statementId)))
    .for('update');
  if (!statement) throw notFound('payroll_statement');
  ctx.expectVersion(statement.version);
  if (statement.state !== 'ready') throw refuse('domain_rule_violated', 'statement_not_ready');
  const reason = input.reason.trim();
  if (reason.length < 3) throw refuse('invalid_input', 'reason_required', ['reason']);
  await authorize(ctx, { capability: PUBLISH, subject: aboutPerson(statement), classes: ['payroll_financial'] });
  const run = await lockRun(ctx, statement.runId);
  await ctx.tx.update(payrollStatement)
    .set({ state: 'withheld', withheldReason: reason, version: statement.version + 1 })
    .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, statement.id)));
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_statement.withheld',
    subject: statementAuditSubject(statement),
    reason,
    changes: [{ table: payrollStatement, id: statement.id, fields: [{ column: payrollStatement.state, from: 'ready', to: 'withheld' }, payrollStatement.withheldReason] }],
  });
  await refreshPublication(ctx, run, 'statement_withheld');
  return { id: statement.id, state: 'withheld' };
});

export interface RecordPaymentInput {
  readonly runId: Id;
  readonly paidOn: LocalDate;
  /** One relationship's payment; default the whole run. */
  readonly relationshipId?: Id | null;
  /** The evidence covers everyone on the run: the payment fact becomes `confirmed`. */
  readonly confirmsAll: boolean;
  readonly note?: string | null;
  /** A receipt (PDF or image, base64), stored as a Document of type `payment_receipt` (needs `huvela.documents.manage`). */
  readonly file?: { readonly name: string; readonly content: string } | null;
  readonly onBehalfOf?: string | null;
}

/** Records proof of payment for the run or one relationship (send the run's version last read). */
export const recordPayment = defineCommand('payroll.recordPayment', async (ctx, input: RecordPaymentInput): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  if (!['handed_off', 'result_received', 'result_accepted'].includes(run.state)) throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  let personId: Id | null = null;
  if (input.relationshipId) {
    const [statement] = await ctx.tx.select({ personId: payrollStatement.personId }).from(payrollStatement)
      .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.runId, run.id), eq(payrollStatement.relationshipId, input.relationshipId)))
      .limit(1);
    if (!statement) throw refuse('domain_rule_violated', 'relationship_other_entity', ['relationshipId']);
    personId = statement.personId;
    await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: { personId, relationshipId: input.relationshipId, legalEntityId: run.legalEntityId }, classes: ['payroll_financial'] });
  }
  const document = input.file
    ? await storeDocument(ctx, {
        type: 'payment_receipt',
        legalEntityId: run.legalEntityId,
        ...(input.relationshipId ? { relationshipId: input.relationshipId } : {}),
        subject: { kind: payrollRunKind, id: run.id },
        dataClass: 'payroll_financial',
        title: `${run.periodKey} · ${input.paidOn}`,
        file: input.file,
      })
    : null;
  const id = newId();
  await ctx.tx.insert(payrollPaymentEvidence).values({
    id,
    organizationId: ctx.organization.id,
    runId: run.id,
    relationshipId: input.relationshipId ?? null,
    personId,
    legalEntityId: run.legalEntityId,
    documentId: document?.id ?? null,
    paidOn: input.paidOn,
    note: input.note?.trim() || null,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    recordedAt: ctx.clock.now(),
  });
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_payment_evidence.recorded',
    subject: runAuditSubject(run),
    changes: [{ table: payrollPaymentEvidence, id, fields: [payrollPaymentEvidence.paidOn, payrollPaymentEvidence.documentId] }],
  });
  const payment = input.confirmsAll ? 'confirmed' : run.payment === 'confirmed' ? 'confirmed' : 'partial';
  await publishVacationEvidence(ctx, run, input.relationshipId ?? (input.confirmsAll ? run.relationshipId : null), 'payment', id);
  return runView(await setRunFacts(ctx, run, { payment, paymentReason: null }, 'payment_recorded'));
});

/** Waives the publication or the payment evidence of a run with a reason (send the run's version last read). */
export const waiveEvidence = defineCommand('payroll.waiveEvidence', async (ctx, input: { runId: Id; fact: 'publication' | 'payment'; reason: string }): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  if (run.state !== 'result_accepted') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const reason = input.reason.trim();
  if (reason.length < 5) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (input.fact === 'publication' && !ctx.can(PUBLISH)) throw refuse('domain_rule_violated', 'publication_waiver_permission');
  const set = input.fact === 'publication' ? { publication: 'waived' as const, publicationReason: reason } : { payment: 'waived' as const, paymentReason: reason };
  return runView(await setRunFacts(ctx, run, set, `${input.fact}_waived`, reason));
});

/** Closes a run (send its version last read): its result accepted, publication and payment complete or waived. */
export const closeRun = defineCommand('payroll.closeRun', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  const [blocker] = closeBlockers(run);
  if (blocker) throw refuse('domain_rule_violated', blocker);
  await ctx.tx.update(payrollResultFile)
    .set({ content: null, clearedAt: ctx.clock.now() })
    .where(and(eq(payrollResultFile.organizationId, ctx.organization.id), eq(payrollResultFile.runId, run.id), isNotNull(payrollResultFile.content)));
  const closed = await moveRun(ctx, run, 'closed', { action: 'closed', set: { closedAt: ctx.clock.now(), closedBy: actorId(ctx) } });
  await publish(ctx, runClosed, {
    subject: { kind: payrollRunKind, id: run.id },
    data: { runId: run.id, legalEntityId: run.legalEntityId, revision: run.revision, periodKey: run.periodKey, runKind: run.runKind },
  });
  return runView(closed);
});

// ---------------------------------------------------------------------------------------------
// Payroll's view of the statements of a run

export interface RunStatementView {
  readonly id: Id;
  readonly resultVersionId: Id;
  readonly relationshipId: Id;
  readonly personName: string;
  readonly kind: StatementKind;
  readonly state: StatementState;
  /** Absent when the viewer's Grant lacks `payroll_financial`. */
  readonly withheldReason?: string | null;
  readonly publishedAt: Instant | null;
  readonly supersedeReason: string | null;
  readonly openQuestions: number;
  readonly version: number;
}

export interface PaymentEvidenceView {
  readonly id: Id;
  readonly paidOn: LocalDate;
  readonly scope: 'run' | 'person';
  readonly relationshipId: Id | null;
  readonly documentId: Id | null;
  readonly onBehalfOf: string | null;
  readonly recordedAt: Instant;
}

export interface RunStatementsView {
  readonly runId: Id;
  readonly statements: readonly RunStatementView[];
  /** Statements of the run about people outside the viewer's population: counted, never named. */
  readonly outsideAccess: number;
  readonly evidence: readonly PaymentEvidenceView[];
}

interface StatementListRow {
  readonly id: Id;
  readonly resultVersionId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly kind: StatementKind;
  readonly state: StatementState;
  readonly withheldReason: string | null;
  readonly publishedAt: Instant | null;
  readonly supersedeReason: string | null;
  readonly version: number;
}

async function openQuestionsOf(ctx: OperationContext, statementIds: readonly Id[]): Promise<ReadonlyMap<Id, number>> {
  if (statementIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ statementId: payrollStatementQuestion.statementId }).from(payrollStatementQuestion)
    .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), inArray(payrollStatementQuestion.statementId, [...statementIds]), eq(payrollStatementQuestion.state, 'open')));
  const out = new Map<Id, number>();
  for (const row of rows) out.set(row.statementId, (out.get(row.statementId) ?? 0) + 1);
  return out;
}

/** The statements of a run for the relationships the viewer reaches, and its payment evidence. */
export const runStatements = defineQuery('payroll.runStatements', async (ctx, input: { runId: Id }): Promise<RunStatementsView> => {
  const run = await findRun(ctx, input.runId);
  const rows = await readWithAccess<StatementListRow>(ctx, {
    capability: 'huvela.payroll.view',
    subjectKind: payrollStatementKind,
    subject: statementSubject,
    tables: [payrollStatement],
    describe: { query: 'payroll.runStatements', runId: run.id },
    query: ({ where, select }) => ctx.tx.select({
      id: payrollStatement.id,
      resultVersionId: payrollStatement.resultVersionId,
      relationshipId: payrollStatement.relationshipId,
      personId: payrollStatement.personId,
      kind: payrollStatement.kind,
      state: payrollStatement.state,
      withheldReason: payrollStatement.withheldReason,
      publishedAt: payrollStatement.publishedAt,
      supersedeReason: payrollStatement.supersedeReason,
      version: payrollStatement.version,
      ...select,
    }).from(payrollStatement).where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.runId, run.id), where)) as unknown as Promise<StatementListRow[]>,
  });
  const total = (await statementsOfRun(ctx, run.id)).length;
  const questions = await openQuestionsOf(ctx, rows.map(row => row.id));
  const names = await namesOf(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const evidence = await ctx.tx.select().from(payrollPaymentEvidence)
    .where(and(eq(payrollPaymentEvidence.organizationId, ctx.organization.id), eq(payrollPaymentEvidence.runId, run.id)))
    .orderBy(desc(payrollPaymentEvidence.recordedAt));
  const statements: RunStatementView[] = [];
  for (const row of rows) {
    if (!row.resultVersionId || !row.relationshipId || !row.personId || !row.kind || !row.state || row.version === undefined) continue;
    statements.push({
      id: row.id,
      resultVersionId: row.resultVersionId,
      relationshipId: row.relationshipId,
      personName: names.get(row.personId) ?? '',
      kind: row.kind,
      state: row.state,
      ...(row.accessHidden.includes('withheldReason') ? {} : { withheldReason: row.withheldReason ?? null }),
      publishedAt: row.publishedAt ?? null,
      supersedeReason: row.supersedeReason ?? null,
      openQuestions: questions.get(row.id) ?? 0,
      version: row.version,
    });
  }
  statements.sort((a, b) => a.personName.localeCompare(b.personName) || a.kind.localeCompare(b.kind));
  return {
    runId: run.id,
    statements,
    outsideAccess: total - rows.length,
    evidence: evidence.map(row => ({
      id: row.id,
      paidOn: row.paidOn,
      scope: row.relationshipId ? 'person' : 'run',
      relationshipId: row.relationshipId,
      documentId: row.documentId,
      onBehalfOf: row.onBehalfOf,
      recordedAt: row.recordedAt,
    })),
  };
});

// ---------------------------------------------------------------------------------------------
// For me › My statements

export interface MyStatementItem {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly kind: StatementKind;
  readonly periodKey: string;
  readonly year: number;
  /** `published` stands; `superseded` was replaced by a later statement, for the reason given. */
  readonly state: 'published' | 'superseded';
  readonly publishedAt: Instant | null;
  readonly supersededBy: Id | null;
  readonly supersedeReason: string | null;
  readonly questions: number;
}

export interface MyStatementsView {
  /** The signed-in user is linked to a Person. */
  readonly linked: boolean;
  /** The relationships the statements belong to, for the switcher of a person with more than one. */
  readonly relationships: readonly { readonly relationshipId: Id; readonly legalEntityName: string }[];
  readonly statements: readonly MyStatementItem[];
}

interface OwnRow {
  readonly id: Id;
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: StatementKind;
  readonly periodKey: string;
  readonly state: StatementState;
  readonly publishedAt: Instant | null;
  readonly supersededBy: Id | null;
  readonly supersedeReason: string | null;
  readonly documentVersionId: Id | null;
}

type Own = OwnRow;

async function ownStatements(ctx: OperationContext, personId: Id, only: Id | null): Promise<Own[]> {
  const rows = await readWithAccess<OwnRow>(ctx, {
    capability: VIEW_OWN,
    subjectKind: payrollStatementKind,
    subject: statementSubject,
    selfOnly: true,
    tables: [payrollStatement],
    describe: { query: 'payroll.myStatements' },
    query: ({ where, select }) => ctx.tx.select({
      id: payrollStatement.id,
      runId: payrollStatement.runId,
      relationshipId: payrollStatement.relationshipId,
      legalEntityId: payrollStatement.legalEntityId,
      kind: payrollStatement.kind,
      periodKey: payrollStatement.periodKey,
      state: payrollStatement.state,
      publishedAt: payrollStatement.publishedAt,
      supersededBy: payrollStatement.supersededBy,
      supersedeReason: payrollStatement.supersedeReason,
      documentVersionId: payrollStatement.documentVersionId,
      ...select,
    })
      .from(payrollStatement)
      .where(and(
        eq(payrollStatement.organizationId, ctx.organization.id),
        eq(payrollStatement.personId, personId),
        inArray(payrollStatement.state, ['published', 'superseded']),
        only ? eq(payrollStatement.id, only) : undefined,
        where,
      ))
      .orderBy(desc(payrollStatement.periodKey), asc(payrollStatement.kind), desc(payrollStatement.publishedAt)) as unknown as Promise<OwnRow[]>,
  });
  const out: Own[] = [];
  for (const row of rows) {
    if (!row.runId || !row.relationshipId || !row.legalEntityId || !row.kind || !row.periodKey || !row.state) continue;
    const own: Own = {
      id: row.id,
      runId: row.runId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      kind: row.kind,
      periodKey: row.periodKey,
      state: row.state,
      publishedAt: row.publishedAt ?? null,
      supersededBy: row.supersededBy ?? null,
      supersedeReason: row.supersedeReason ?? null,
      documentVersionId: row.documentVersionId ?? null,
    };
    if (visibleToPerson(own)) out.push(own);
  }
  return out;
}

async function entityNames(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  const out = new Map<Id, string>();
  for (const id of new Set(ids)) out.set(id, (await getLegalEntity(ctx, { id })).displayName);
  return out;
}

async function questionCounts(ctx: OperationContext, personId: Id): Promise<ReadonlyMap<Id, number>> {
  const rows = await ctx.tx.select({ statementId: payrollStatementQuestion.statementId }).from(payrollStatementQuestion)
    .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), eq(payrollStatementQuestion.personId, personId)));
  const out = new Map<Id, number>();
  for (const row of rows) out.set(row.statementId, (out.get(row.statementId) ?? 0) + 1);
  return out;
}

function itemOf(row: Own, names: ReadonlyMap<Id, string>, questions: ReadonlyMap<Id, number>): MyStatementItem {
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    legalEntityName: names.get(row.legalEntityId) ?? '',
    kind: row.kind,
    periodKey: row.periodKey,
    year: Number(row.periodKey.slice(0, 4)),
    state: row.state === 'superseded' ? 'superseded' : 'published',
    publishedAt: row.publishedAt,
    supersededBy: row.supersededBy,
    supersedeReason: row.supersedeReason,
    questions: questions.get(row.id) ?? 0,
  };
}

/**
 * "My statements": the signed-in Person's published statements of every relationship, newest
 * period first, superseded ones marked, under the self rule only. A former worker keeps it.
 */
export const myStatements = defineQuery('payroll.myStatements', async (ctx, _input: Record<string, never>): Promise<MyStatementsView> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { linked: false, relationships: [], statements: [] };
  const rows = await ownStatements(ctx, personId, null);
  const names = await entityNames(ctx, rows.map(row => row.legalEntityId));
  const questions = await questionCounts(ctx, personId);
  const statements = rows.map(row => itemOf(row, names, questions));
  const relationships = [...new Map(statements.map(item => [item.relationshipId, { relationshipId: item.relationshipId, legalEntityName: item.legalEntityName }])).values()];
  return { linked: true, relationships, statements };
});

export interface MyQuestionView {
  readonly id: Id;
  readonly text: string;
  readonly state: QuestionState;
  readonly answer: string | null;
  readonly askedAt: Instant;
  readonly answeredAt: Instant | null;
  readonly version: number;
}

export interface MyStatementDetail extends MyStatementItem {
  readonly thread: readonly MyQuestionView[];
  /** The other statements of the same relationship, run and kind: the one that replaced this one, or those it replaced. */
  readonly related: readonly { readonly id: Id; readonly state: 'published' | 'superseded'; readonly publishedAt: Instant | null }[];
}

interface OwnQuestionRow {
  readonly id: Id;
  readonly text: string;
  readonly state: QuestionState;
  readonly answer: string | null;
  readonly askedAt: Instant;
  readonly answeredAt: Instant | null;
  readonly version: number;
}

/** One of my statements with its questions and the statements it replaced or was replaced by; `not_found` if it is not mine. */
export const myStatement = defineQuery('payroll.myStatement', async (ctx, input: { id: Id }): Promise<MyStatementDetail> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw notFound('payroll_statement');
  const all = await ownStatements(ctx, personId, null);
  const row = all.find(item => item.id === input.id);
  if (!row) throw notFound('payroll_statement');
  const names = await entityNames(ctx, [row.legalEntityId]);
  const questions = await questionCounts(ctx, personId);
  const thread = await readWithAccess<OwnQuestionRow>(ctx, {
    capability: VIEW_OWN,
    subjectKind: payrollQuestionKind,
    subject: questionSubject,
    selfOnly: true,
    tables: [payrollStatementQuestion],
    query: ({ where, select }) => ctx.tx.select({
      id: payrollStatementQuestion.id,
      text: payrollStatementQuestion.text,
      state: payrollStatementQuestion.state,
      answer: payrollStatementQuestion.answer,
      askedAt: payrollStatementQuestion.askedAt,
      answeredAt: payrollStatementQuestion.answeredAt,
      version: payrollStatementQuestion.version,
      ...select,
    })
      .from(payrollStatementQuestion)
      .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), eq(payrollStatementQuestion.statementId, row.id), where))
      .orderBy(asc(payrollStatementQuestion.askedAt)) as unknown as Promise<OwnQuestionRow[]>,
  });
  const related = all.filter(other => other.id !== row.id && other.relationshipId === row.relationshipId && other.runId === row.runId && other.kind === row.kind);
  return {
    ...itemOf(row, names, questions),
    thread: thread.flatMap(item => (item.text !== undefined && item.state && item.askedAt && item.version !== undefined
      ? [{ id: item.id, text: item.text, state: item.state, answer: item.answer ?? null, askedAt: item.askedAt, answeredAt: item.answeredAt ?? null, version: item.version }]
      : [])),
    related: related.map(other => ({ id: other.id, state: other.state === 'superseded' ? 'superseded' as const : 'published' as const, publishedAt: other.publishedAt })),
  };
});

/** Opens one of my statements: a short-lived Read Link to its version, whose issuance the documents kernel logs. */
export const openMyStatement = defineQuery('payroll.openMyStatement', async (ctx, input: { id: Id }): Promise<ReadLink> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw notFound('payroll_statement');
  const [row] = await ownStatements(ctx, personId, input.id);
  if (!row?.documentVersionId) throw notFound('payroll_statement');
  return readLink(ctx, { versionId: row.documentVersionId, inline: true });
});

/**
 * The subject authorizer of the statements' Documents: a statement's Person reads it under
 * `huvela.payroll.view_own` (self rule, their stage); someone else under `huvela.payroll.view` with
 * `payroll_financial` over the relationship. A statement that was never published is denied to
 * everyone: its Document does not exist yet, and a later correction never reopens an earlier one.
 */
export async function statementDocumentAccess(ctx: OperationContext, input: { readonly subjectId: Id }): Promise<'allowed' | 'denied'> {
  const [row] = await ctx.tx.select({ state: payrollStatement.state, documentVersionId: payrollStatement.documentVersionId, personId: payrollStatement.personId })
    .from(payrollStatement)
    .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, input.subjectId)))
    .limit(1);
  if (!row || !visibleToPerson(row)) return 'denied';
  const own = row.personId === await linkedPersonOf(ctx);
  const capability = own ? VIEW_OWN : 'huvela.payroll.view';
  if (!ctx.can(capability)) return 'denied';
  try {
    const found = await readWithAccess<{ id: Id; documentId: Id | null }>(ctx, {
      capability,
      subjectKind: payrollStatementKind,
      subject: statementSubject,
      tables: [payrollStatement],
      ...(own ? { selfOnly: true } : { fields: { documentId: ['payroll_financial'] } }),
      query: ({ where, select }) => ctx.tx.select({ id: payrollStatement.id, documentId: payrollStatement.documentId, ...select })
        .from(payrollStatement)
        .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, input.subjectId), where)) as unknown as Promise<{ id: Id; documentId: Id | null }[]>,
    });
    const [reached] = found;
    return reached && (own || !reached.accessHidden.includes('documentId')) ? 'allowed' : 'denied';
  }
  catch {
    return 'denied';
  }
}

// ---------------------------------------------------------------------------------------------
// Statement Questions

/** Asks a question about one of my published statements; it never alters the statement. */
export const askStatementQuestion = defineCommand('payroll.askStatementQuestion', async (ctx, input: { statementId: Id; text: string }): Promise<{ id: Id }> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw notFound('payroll_statement');
  const [statement] = await ctx.tx.select().from(payrollStatement)
    .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.id, input.statementId), eq(payrollStatement.personId, personId)))
    .limit(1);
  if (!statement || !visibleToPerson(statement)) throw notFound('payroll_statement');
  const text = input.text.trim();
  if (text.length < 3 || text.length > 2000) throw refuse('invalid_input', 'question_text', ['text']);
  await authorize(ctx, { capability: ASK, subject: aboutPerson(statement), classes: [], selfOnly: true });
  const id = newId();
  await ctx.tx.insert(payrollStatementQuestion).values({
    id,
    organizationId: ctx.organization.id,
    statementId: statement.id,
    runId: statement.runId,
    relationshipId: statement.relationshipId,
    personId,
    legalEntityId: statement.legalEntityId,
    state: 'open',
    text,
    askedBy: actorId(ctx),
    askedAt: ctx.clock.now(),
  });
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_statement_question.asked',
    subject: questionAuditSubject({ id, legalEntityId: statement.legalEntityId, personId, relationshipId: statement.relationshipId }),
    changes: [{ table: payrollStatementQuestion, id, fields: [{ column: payrollStatementQuestion.state, to: 'open' }] }],
  });
  return { id };
});

async function lockQuestion(ctx: CommandContext, id: Id): Promise<QuestionRow> {
  const [row] = await ctx.tx.select().from(payrollStatementQuestion)
    .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), eq(payrollStatementQuestion.id, id)))
    .for('update');
  if (!row) throw notFound('payroll_statement_question');
  return row;
}

/** Answers a question (payroll; send its version last read); the Person is told, without the answer in the notification. */
export const answerStatementQuestion = defineCommand('payroll.answerStatementQuestion', async (ctx, input: { questionId: Id; answer: string }): Promise<{ id: Id; state: QuestionState }> => {
  const row = await lockQuestion(ctx, input.questionId);
  ctx.expectVersion(row.version);
  if (row.state === 'closed') throw refuse('domain_rule_violated', 'question_closed');
  const answer = input.answer.trim();
  if (answer.length < 3 || answer.length > 4000) throw refuse('invalid_input', 'answer_text', ['answer']);
  await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: aboutPerson(row), classes: ['payroll_financial'] });
  await ctx.tx.update(payrollStatementQuestion)
    .set({ state: 'answered', answer, answeredBy: actorId(ctx), answeredAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), eq(payrollStatementQuestion.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_statement_question.answered',
    subject: questionAuditSubject(row),
    changes: [{ table: payrollStatementQuestion, id: row.id, fields: [{ column: payrollStatementQuestion.state, from: row.state, to: 'answered' }, payrollStatementQuestion.answeredAt] }],
  });
  await emit(ctx, {
    type: questionAnsweredType,
    recipients: [{ personId: row.personId }],
    subject: { kind: payrollStatementKind, id: row.statementId, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    key: `payroll.question_answered:${row.id}:${row.version + 1}`,
  });
  return { id: row.id, state: 'answered' };
});

/** Closes a question: the Person who asked it, or payroll (send its version last read). */
export const closeStatementQuestion = defineCommand('payroll.closeStatementQuestion', async (ctx, input: { questionId: Id }): Promise<{ id: Id; state: QuestionState }> => {
  const row = await lockQuestion(ctx, input.questionId);
  ctx.expectVersion(row.version);
  if (row.state === 'closed') return { id: row.id, state: 'closed' };
  const own = await linkedPersonOf(ctx) === row.personId;
  await authorize(ctx, own
    ? { capability: ASK, subject: aboutPerson(row), classes: [], selfOnly: true }
    : { capability: 'huvela.payroll.prepare', subject: aboutPerson(row), classes: ['payroll_financial'] });
  await ctx.tx.update(payrollStatementQuestion)
    .set({ state: 'closed', closedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), eq(payrollStatementQuestion.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_statement_question.closed',
    subject: questionAuditSubject(row),
    changes: [{ table: payrollStatementQuestion, id: row.id, fields: [{ column: payrollStatementQuestion.state, from: row.state, to: 'closed' }] }],
  });
  return { id: row.id, state: 'closed' };
});

export interface QuestionListItem {
  readonly id: Id;
  readonly statementId: Id;
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly personName: string;
  readonly periodKey: string;
  readonly kind: StatementKind;
  readonly text: string;
  readonly answer: string | null;
  readonly state: QuestionState;
  readonly askedAt: Instant;
  readonly answeredAt: Instant | null;
  readonly version: number;
}

interface QuestionListRow {
  readonly id: Id;
  readonly statementId: Id;
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly periodKey: string;
  readonly kind: StatementKind;
  readonly text: string;
  readonly answer: string | null;
  readonly state: QuestionState;
  readonly askedAt: Instant;
  readonly answeredAt: Instant | null;
  readonly version: number;
}

/** Statement Questions for payroll, newest first, for the relationships the viewer reaches. */
export const statementQuestions = defineQuery('payroll.statementQuestions', async (ctx, input: { state?: QuestionState | null }): Promise<readonly QuestionListItem[]> => {
  const filter: SQL | undefined = input.state ? eq(payrollStatementQuestion.state, input.state) : undefined;
  const rows = await readWithAccess<QuestionListRow>(ctx, {
    capability: 'huvela.payroll.view',
    subjectKind: payrollQuestionKind,
    subject: questionSubject,
    tables: [payrollStatementQuestion, payrollStatement],
    describe: { query: 'payroll.statementQuestions', ...(input.state ? { state: input.state } : {}) },
    query: ({ where, select }) => ctx.tx.select({
      id: payrollStatementQuestion.id,
      statementId: payrollStatementQuestion.statementId,
      runId: payrollStatementQuestion.runId,
      relationshipId: payrollStatementQuestion.relationshipId,
      personId: payrollStatementQuestion.personId,
      periodKey: payrollStatement.periodKey,
      kind: payrollStatement.kind,
      text: payrollStatementQuestion.text,
      answer: payrollStatementQuestion.answer,
      state: payrollStatementQuestion.state,
      askedAt: payrollStatementQuestion.askedAt,
      answeredAt: payrollStatementQuestion.answeredAt,
      version: payrollStatementQuestion.version,
      ...select,
    })
      .from(payrollStatementQuestion)
      .innerJoin(payrollStatement, and(eq(payrollStatement.organizationId, payrollStatementQuestion.organizationId), eq(payrollStatement.id, payrollStatementQuestion.statementId)))
      .where(and(eq(payrollStatementQuestion.organizationId, ctx.organization.id), filter, where))
      .orderBy(desc(payrollStatementQuestion.askedAt)) as unknown as Promise<QuestionListRow[]>,
  });
  const names = await namesOf(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const out: QuestionListItem[] = [];
  for (const row of rows) {
    if (!row.statementId || !row.runId || !row.relationshipId || !row.personId || !row.periodKey || !row.kind || row.text === undefined || !row.state || !row.askedAt || row.version === undefined) continue;
    out.push({
      id: row.id,
      statementId: row.statementId,
      runId: row.runId,
      relationshipId: row.relationshipId,
      personName: names.get(row.personId) ?? '',
      periodKey: row.periodKey,
      kind: row.kind,
      text: row.text,
      answer: row.answer ?? null,
      state: row.state,
      askedAt: row.askedAt,
      answeredAt: row.answeredAt ?? null,
      version: row.version,
    });
  }
  return out;
});
