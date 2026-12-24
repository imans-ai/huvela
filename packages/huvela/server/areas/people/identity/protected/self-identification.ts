/**
 * The Voluntary Self-identification: gender identity, sexual orientation, race and disability for
 * diversity, each `not_asked`, `declined` or a value, given by consent.
 *
 * - Written only by the person (the self rule; a Grant never writes about oneself and no other
 *   path exists).
 * - Read individually only by the person (`selfOnly`: no Grant opens it, whatever its classes); the
 *   privacy officer receives it only inside a data-subject export (the export handler). Aggregates
 *   leave the area only as Composition Releases (`protectedAggregate`).
 * - Withdrawing consent clears every answer at once and records when; the rows keep no value.
 *
 * Never linked to the Statutory Declaration, never shown to a manager.
 */
import { and, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import type { Instant } from '../../../../kernel/time';
import { findPerson } from '../persons/person-rows';
import { eraseWithdrawnFromReleases } from './aggregate';
import { type AnswerState, SELF_IDENTIFICATION_OPTIONS, answerProblem, answerState } from './domain/protected';
import { refuse } from './errors';
import { selfIdentificationKind } from './kinds';
import { SELF_IDENTIFICATION_QUESTIONS, type SelfIdentificationAnswer, type SelfIdentificationQuestion, peopleSelfIdentification } from './schema';

export interface SelfIdentificationItem {
  readonly question: SelfIdentificationQuestion;
  readonly answer: AnswerState;
  readonly options: readonly string[];
  readonly answeredAt: Instant | null;
}

export interface SelfIdentificationView {
  readonly items: readonly SelfIdentificationItem[];
  /** When consent was last withdrawn, if it was and nothing was answered since. */
  readonly withdrawnAt: Instant | null;
  /** The record's version (the highest of its rows), for `If-Match`. */
  readonly version: number;
}

export interface RecordSelfIdentificationInput {
  readonly answers: readonly { readonly question: SelfIdentificationQuestion; readonly answer: SelfIdentificationAnswer; readonly value?: string | null }[];
}

async function ownPerson(ctx: OperationContext): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  return personId;
}

/** The person alone writes it: the self rule on a self-only record, which no Grant opens. */
async function authorizeSelf(ctx: OperationContext, personId: Id): Promise<void> {
  await authorize(ctx, { capability: 'huvela.self.use', subject: { personId }, classes: ['protected'], selfOnly: true });
}

type Row = typeof peopleSelfIdentification.$inferSelect;

interface SelfRow {
  readonly id: Id;
  readonly question: SelfIdentificationQuestion;
  readonly answer: SelfIdentificationAnswer;
  readonly value: string | null;
  readonly answeredAt: Instant;
  readonly withdrawnAt: Instant | null;
  readonly version: number;
}

async function storedRows(ctx: OperationContext, personId: Id, options: { lock?: boolean } = {}): Promise<Row[]> {
  const query = ctx.tx.select().from(peopleSelfIdentification)
    .where(and(eq(peopleSelfIdentification.organizationId, ctx.organization.id), eq(peopleSelfIdentification.personId, personId)));
  return options.lock ? query.for('update') : query;
}

/**
 * The viewer's own Voluntary Self-identification, through the access module under the self rule
 * only (`selfOnly`): one item per question, `not_asked` where nothing was answered. Each read of a
 * stored answer is a sensitive read and is logged.
 */
export const mySelfIdentification = defineQuery('people.mySelfIdentification', async (ctx, _input: Record<string, never>): Promise<SelfIdentificationView> => {
  const personId = await ownPerson(ctx);
  const rows = await readWithAccess<SelfRow>(ctx, {
    capability: 'huvela.self.use',
    subjectKind: selfIdentificationKind,
    subject: { person: peopleSelfIdentification.personId },
    tables: peopleSelfIdentification,
    selfOnly: true,
    describe: { personId },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleSelfIdentification.id,
      question: peopleSelfIdentification.question,
      answer: peopleSelfIdentification.answer,
      value: peopleSelfIdentification.value,
      answeredAt: peopleSelfIdentification.answeredAt,
      withdrawnAt: peopleSelfIdentification.withdrawnAt,
      version: peopleSelfIdentification.version,
      ...select,
    }).from(peopleSelfIdentification)
      .where(and(eq(peopleSelfIdentification.organizationId, ctx.organization.id), eq(peopleSelfIdentification.personId, personId), where)) as unknown as Promise<SelfRow[]>,
  });
  const readable = rows.filter(row => !row.accessHidden.includes('answer'));
  const items = SELF_IDENTIFICATION_QUESTIONS.map((question): SelfIdentificationItem => {
    const row = readable.find(item => item.question === question);
    return {
      question,
      answer: answerState(row ? { answer: row.answer as string, value: (row.value ?? null) as string | null } : undefined),
      options: SELF_IDENTIFICATION_OPTIONS[question],
      answeredAt: (row?.answeredAt ?? null) as Instant | null,
    };
  });
  const withdrawals = rows.map(row => (row.withdrawnAt ?? null) as Instant | null).filter((value): value is Instant => value !== null);
  return {
    items,
    withdrawnAt: withdrawals.length > 0 && items.every(item => item.answer.state === 'not_asked') ? withdrawals.sort().at(-1)! : null,
    version: rows.reduce((highest, row) => Math.max(highest, (row.version ?? 0) as number), 0),
  };
});

/**
 * The person answers or declines questions of their Voluntary Self-identification (send the
 * record's version). Questions left out keep their answer. Nobody else can call it for them.
 */
export const recordSelfIdentification = defineCommand('people.recordSelfIdentification', async (ctx, input: RecordSelfIdentificationInput): Promise<SelfIdentificationView> => {
  const personId = await ownPerson(ctx);
  await findPerson(ctx, personId, { lock: true });
  await authorizeSelf(ctx, personId);
  const rows = await storedRows(ctx, personId, { lock: true });
  ctx.expectVersion(rows.reduce((highest, row) => Math.max(highest, row.version), 0));
  await saveAnswers(ctx, personId, input, rows);
  return mySelfIdentification(ctx, {});
});

/** Shared write path for self-service and the development-only fictional seed. */
export async function saveAnswers(ctx: CommandContext, personId: Id, input: RecordSelfIdentificationInput, rows: readonly Row[]): Promise<void> {
  const seen = new Set<string>();
  for (const given of input.answers) {
    if (!(SELF_IDENTIFICATION_QUESTIONS as readonly string[]).includes(given.question)) throw refuse('invalid_input', 'unknown_question', ['answers']);
    if (seen.has(given.question)) throw refuse('invalid_input', 'question_twice', ['answers']);
    seen.add(given.question);
    const answer: AnswerState = given.answer === 'value'
      ? { state: 'value', value: (given.value ?? '').trim() }
      : { state: given.answer === 'declined' ? 'declined' : 'not_asked' };
    if (answerProblem(given.question, answer)) throw refuse('invalid_input', 'unknown_option', ['answers', given.question]);
    const value = answer.state === 'value' ? answer.value : null;
    const existing = rows.find(row => row.question === given.question);
    const now = ctx.clock.now();
    let id: Id;
    if (existing) {
      if (existing.answer === answer.state && existing.value === value) continue;
      id = existing.id;
      await ctx.tx.update(peopleSelfIdentification)
        .set({ answer: answer.state, value, answeredAt: now, withdrawnAt: null, version: existing.version + 1 })
        .where(eq(peopleSelfIdentification.id, existing.id));
    }
    else {
      id = newId();
      await ctx.tx.insert(peopleSelfIdentification).values({
        id,
        organizationId: ctx.organization.id,
        personId,
        question: given.question,
        answer: answer.state,
        value,
        answeredAt: now,
      });
    }
    await recordAuditEvent(ctx, {
      action: 'people.self_identification.answered',
      subject: { kind: selfIdentificationKind, id, personId },
      changes: [{ table: peopleSelfIdentification, id, fields: [{ column: peopleSelfIdentification.question, to: given.question }, peopleSelfIdentification.answer, peopleSelfIdentification.value] }],
    });
  }
  if (seen.size === 0) throw refuse('invalid_input', 'nothing_answered', ['answers']);
  // A save that changed nothing still leaves a trace that the person confirmed their answers.
  await recordAuditEvent(ctx, { action: 'people.self_identification.saved', subject: { kind: selfIdentificationKind, id: personId, personId } });
}

/**
 * The person withdraws their consent: every answer is cleared at once (stricter than the 30 days
 * the session allows), the cells of the Composition Releases that counted them over these answers
 * are cleared, and the withdrawal recorded (send the record's version).
 */
export const withdrawSelfIdentification = defineCommand('people.withdrawSelfIdentification', async (ctx, _input: Record<string, never>): Promise<SelfIdentificationView> => {
  const personId = await ownPerson(ctx);
  await authorizeSelf(ctx, personId);
  const rows = await storedRows(ctx, personId, { lock: true });
  ctx.expectVersion(rows.reduce((highest, row) => Math.max(highest, row.version), 0));
  const now = ctx.clock.now();
  for (const row of rows) {
    await ctx.tx.update(peopleSelfIdentification)
      .set({ answer: 'not_asked', value: null, withdrawnAt: now, version: row.version + 1 })
      .where(eq(peopleSelfIdentification.id, row.id));
  }
  await recordAuditEvent(ctx, {
    action: 'people.self_identification.withdrawn',
    subject: { kind: selfIdentificationKind, id: personId, personId },
    changes: rows.map(row => ({ table: peopleSelfIdentification, id: row.id, fields: [peopleSelfIdentification.answer, peopleSelfIdentification.value] })),
  });
  // The cells of every Composition Release over these answers that counted the person go too.
  await eraseWithdrawnFromReleases(ctx, personId);
  return mySelfIdentification(ctx, {});
});
