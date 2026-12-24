/**
 * Giving, answering, hiding and withdrawing Recognitions (ADR 0132).
 *
 * - `recognise(ctx, { recipientIds, valueCode?, message, audience })`: the viewer thanks one to ten
 *   colleagues (never themselves) for a Company Value when the Organization has any, with a message
 *   of 20 to 500 characters, asking for the wall (`public`) or not (`private`). Each recipient's
 *   preference gives their part; a recipient without a Host User waits. Limited to the monthly
 *   allowance and to two to the same person a month.
 * - `answerPublication(ctx, { id, allow })`: a recipient on `ask_me_first` lets it be public or
 *   keeps it private.
 * - `hideMine(ctx, { id })`: a recipient removes it, everywhere.
 * - `withdraw(ctx, { id })`: the author removes it, everywhere.
 *
 * Hidden: the limits; the publication rule over the parts; the events when a Recognition becomes
 * public or leaves the wall; the 90-day clock of a removed message; the notifications.
 */
import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { companyValue, companyValueReference } from '../org';
import { linkedPersonOf } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CatalogLabels, catalogItems } from '../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { emit } from '../../kernel/notifications';
import { publish } from '../../kernel/outbox';
import { declarations, trackItem } from '../../kernel/privacy';
import { allowanceProblem, monthOf } from './domain/allowance';
import { MAX_RECIPIENTS, MESSAGE_MAX, MESSAGE_MIN, REQUESTED_AUDIENCES, type RequestedAudience } from './domain/model';
import { initialPart } from './domain/publication';
import { notFound, noPermission, notYours, refuse } from './errors';
import { RECOGNITION_USE, recognitionKind, recognitionToday } from './kinds';
import { activeRecipients, linkedPersons, personRefs } from './people';
import { preferencesOf } from './preferences';
import { recognitionRecipient, recognitionRecognition } from './schema';
import { settingsOf } from './settings';
import { RECOGNITIONS_ACTIVITY, receivedType, recognitionPublished, recognitionWithdrawn, removedTextClock } from './signals';
import { type RecognitionCard, type RecognitionRow, type Standing, cardOf, findRecognition, standingsOf } from './standing';

export interface RecogniseInput {
  /** For the demo; generated otherwise. */
  readonly newId?: Id;
  /** Person ids, one to ten, never the author. */
  readonly recipientIds: readonly Id[];
  /** Required when the Organization has any Company Value. */
  readonly valueCode?: string | null;
  readonly message: string;
  readonly audience: RequestedAudience;
}

/** The Company Values a new Recognition may cite today. */
export async function companyValues(ctx: OperationContext): Promise<{ code: string; labels: CatalogLabels; labelKey: string | null }[]> {
  return (await catalogItems(ctx, { kind: companyValue.key })).items.map(item => ({ code: item.code, labels: item.labels, labelKey: item.labelKey }));
}

/** Whether the Processing Registry declares the activity of the removed-text clock (a test context may declare none). */
const clockDeclared = (): boolean => declarations().some(entry => entry.declaration.activity === RECOGNITIONS_ACTIVITY);

export async function standingOf(ctx: CommandContext, row: RecognitionRow, options: { readonly veil?: boolean } = {}): Promise<Standing> {
  return (await standingsOf(ctx, [row], options)).items.get(row.id)!;
}

/** A Recognition just became public (every part allowed it): it is dated and announced once. */
async function announceIfPublic(ctx: CommandContext, row: RecognitionRow): Promise<void> {
  if (row.publishedAt !== null) return;
  const standing = await standingOf(ctx, row, { veil: false });
  if (standing.publication !== 'public') return;
  await ctx.tx.update(recognitionRecognition).set({ publishedAt: ctx.clock.now() }).where(eq(recognitionRecognition.id, row.id));
  await publish(ctx, recognitionPublished, { subject: { kind: recognitionKind, id: row.id }, data: { recognitionId: row.id } });
}

/** A Recognition left every screen: its message's clock starts and, if it had been public, the intranet is told. */
export async function afterRemoval(ctx: CommandContext, row: RecognitionRow, personIds: readonly Id[]): Promise<void> {
  if (clockDeclared()) {
    await trackItem(ctx, { clock: removedTextClock, item: { kind: recognitionKind, id: row.id }, personIds: [...new Set(personIds)], fields: { removedOn: recognitionToday(ctx) } });
  }
  if (row.publishedAt !== null) await publish(ctx, recognitionWithdrawn, { subject: { kind: recognitionKind, id: row.id }, data: { recognitionId: row.id } });
}

function checkedMessage(message: string): string {
  const text = (message ?? '').trim();
  if (text.length < MESSAGE_MIN || text.length > MESSAGE_MAX) throw refuse('invalid_input', 'message_length', ['message'], { min: MESSAGE_MIN, max: MESSAGE_MAX });
  return text;
}

/**
 * Gives a Recognition from `authorPersonId`, with every rule but who the author is; the command
 * and the demo come here.
 */
export async function writeRecognition(ctx: CommandContext, authorPersonId: Id, input: RecogniseInput): Promise<RecognitionRow> {
  if (!REQUESTED_AUDIENCES.includes(input.audience)) throw refuse('invalid_input', 'unknown_audience', ['audience']);
  const recipientIds = [...new Set(input.recipientIds)];
  if (recipientIds.length === 0 || recipientIds.length > MAX_RECIPIENTS) throw refuse('invalid_input', 'recipient_count', ['recipientIds'], { max: MAX_RECIPIENTS });
  if (recipientIds.includes(authorPersonId)) throw refuse('invalid_input', 'self_recognition', ['recipientIds']);
  const message = checkedMessage(input.message);
  const active = await activeRecipients(ctx, recipientIds);
  if (active.size !== recipientIds.length) throw refuse('invalid_input', 'recipient_not_active', ['recipientIds']);

  // A value is cited when the Organization has any; the reference keeps the label shown today.
  const values = await companyValues(ctx);
  const code = input.valueCode?.trim() || null;
  let value: { code: string; labels: CatalogLabels; labelKey: string | null } | null = null;
  if (code) value = await companyValueReference(ctx, { code });
  else if (values.length > 0) throw refuse('invalid_input', 'value_required', ['valueCode']);

  const settings = await settingsOf(ctx);
  const now = ctx.clock.now();
  const month = monthOf(now);
  const given = await ctx.tx.select({ id: recognitionRecognition.id }).from(recognitionRecognition)
    .where(and(
      eq(recognitionRecognition.organizationId, ctx.organization.id),
      eq(recognitionRecognition.authorPersonId, authorPersonId),
      gte(recognitionRecognition.givenAt, month.from),
      lt(recognitionRecognition.givenAt, month.until),
    ))
    .for('update');
  const givenParts = given.length === 0
    ? []
    : await ctx.tx.select({ recognitionId: recognitionRecipient.recognitionId, personId: recognitionRecipient.personId }).from(recognitionRecipient)
        .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), inArray(recognitionRecipient.recognitionId, given.map(row => row.id))));
  const problem = allowanceProblem({
    givenThisMonth: given.map(row => givenParts.filter(part => part.recognitionId === row.id).map(part => part.personId)),
    allowance: settings.allowance,
    recipients: recipientIds,
  });
  if (problem?.rule === 'allowance_reached') throw refuse('domain_rule_violated', 'allowance_reached', null, { allowance: problem.allowance });
  if (problem?.rule === 'same_person_cap') throw refuse('domain_rule_violated', 'same_person_cap', ['recipientIds']);

  const [row] = await ctx.tx.insert(recognitionRecognition).values({
    ...(input.newId ? { id: input.newId } : {}),
    organizationId: ctx.organization.id,
    authorPersonId,
    message,
    valueCode: value?.code ?? null,
    valueLabels: value?.labels ?? null,
    valueLabelKey: value?.labelKey ?? null,
    audience: input.audience,
    givenAt: now,
  }).returning() as [RecognitionRow];

  const [preferences, linked] = await Promise.all([preferencesOf(ctx, recipientIds), linkedPersons(ctx, recipientIds)]);
  const restricted = (await personRefs(ctx, recipientIds)).restricted;
  const parts = await ctx.tx.insert(recognitionRecipient).values(recipientIds.map((personId) => {
    const chosen = restricted.has(personId) ? 'only_to_me' : preferences.get(personId)?.show ?? settings.defaultPreference;
    return {
      organizationId: ctx.organization.id,
      recognitionId: row.id,
      personId,
      publication: initialPart({ audience: input.audience, preference: chosen, linked: linked.has(personId) }),
    };
  })).returning({ id: recognitionRecipient.id, publication: recognitionRecipient.publication });
  await recordAuditEvent(ctx, {
    action: 'recognition.recognition.given',
    subject: { kind: recognitionKind, id: row.id, personId: authorPersonId },
    changes: [{
      table: recognitionRecognition,
      id: row.id,
      fields: [recognitionRecognition.message, { column: recognitionRecognition.valueCode, to: row.valueCode }, { column: recognitionRecognition.audience, to: row.audience }],
    }, ...parts.map(part => ({ table: recognitionRecipient, id: part.id, fields: [{ column: recognitionRecipient.publication, to: part.publication }] }))],
  });
  await announceIfPublic(ctx, row);

  const recipients = recipientIds.filter(personId => linked.has(personId)).map(personId => ({ personId }));
  if (recipients.length > 0) {
    await emit(ctx, {
      type: receivedType,
      recipients,
      subject: { kind: recognitionKind, id: row.id },
      key: `recognition.received:${row.id}`,
    });
  }
  return row;
}

async function cardFor(ctx: CommandContext, id: Id): Promise<RecognitionCard> {
  const row = await findRecognition(ctx, id);
  if (!row) throw notFound();
  const standings = await standingsOf(ctx, [row]);
  return cardOf(standings, standings.items.get(id)!);
}

async function viewerOf(ctx: CommandContext): Promise<Id> {
  if (!ctx.can(RECOGNITION_USE)) throw noPermission(RECOGNITION_USE);
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw notYours('not_linked');
  return personId;
}

export const recognise = defineCommand('recognition.recognise', async (ctx, input: RecogniseInput): Promise<RecognitionCard> => {
  const author = await viewerOf(ctx);
  const row = await writeRecognition(ctx, author, { recipientIds: input.recipientIds, valueCode: input.valueCode ?? null, message: input.message, audience: input.audience });
  return cardFor(ctx, row.id);
});

/** A Recognition the viewer may see, locked for a change, with its standing; `not_found` otherwise. */
async function visibleForChange(ctx: CommandContext, id: Id): Promise<Standing> {
  const row = await findRecognition(ctx, id, { lock: true });
  if (!row) throw notFound();
  const standing = await standingOf(ctx, row);
  if (!standing.visible) throw notFound();
  ctx.expectVersion(row.version);
  return standing;
}

async function bump(ctx: CommandContext, row: RecognitionRow, values: Partial<typeof recognitionRecognition.$inferInsert>): Promise<RecognitionRow> {
  const [updated] = await ctx.tx.update(recognitionRecognition).set({ ...values, version: row.version + 1 })
    .where(eq(recognitionRecognition.id, row.id)).returning() as [RecognitionRow];
  return updated;
}

export interface AnswerInput {
  readonly id: Id;
  /** `true`: it may be public; `false`: keep it between us. */
  readonly allow: boolean;
}

/** Records a recipient's answer with its audit event and, once every part allows it, the publication; the command and the demo come here. */
export async function writeAnswer(ctx: CommandContext, standing: Standing, personId: Id, allow: boolean): Promise<RecognitionRow> {
  const part = standing.parts.find(item => item.personId === personId);
  if (!part) throw notYours('not_recipient');
  if (part.effective !== 'pending') throw refuse('domain_rule_violated', 'nothing_to_answer');
  const publication = allow ? 'allowed' : 'private';
  const [changed] = await ctx.tx.update(recognitionRecipient).set({ publication, decidedAt: ctx.clock.now() })
    .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), eq(recognitionRecipient.recognitionId, standing.row.id), eq(recognitionRecipient.personId, personId)))
    .returning({ id: recognitionRecipient.id });
  const row = await bump(ctx, standing.row, {});
  await recordAuditEvent(ctx, {
    action: allow ? 'recognition.publication.allowed' : 'recognition.publication.kept_private',
    subject: { kind: recognitionKind, id: row.id, personId },
    changes: [{ table: recognitionRecipient, id: changed!.id, fields: [{ column: recognitionRecipient.publication, from: part.stored, to: publication }] }],
  });
  if (allow) await announceIfPublic(ctx, row);
  return row;
}

/** A recipient on `ask_me_first` answers the publication question (send the version read). */
export const answerPublication = defineCommand('recognition.answerPublication', async (ctx, input: AnswerInput): Promise<RecognitionCard> => {
  const viewer = await viewerOf(ctx);
  const standing = await visibleForChange(ctx, input.id);
  if (standing.role !== 'recipient') throw notYours('not_recipient');
  const row = await writeAnswer(ctx, standing, viewer, input.allow);
  return cardFor(ctx, row.id);
});

/** Removes a Recognition for one of its recipients, everywhere, with its audit event and the clock; the command and the demo come here. */
export async function writeHide(ctx: CommandContext, standing: Standing, personId: Id): Promise<RecognitionRow> {
  if (!standing.parts.some(item => item.personId === personId)) throw notYours('not_recipient');
  const now = ctx.clock.now();
  const part = standing.parts.find(item => item.personId === personId)!;
  const [changed] = await ctx.tx.update(recognitionRecipient).set({ publication: 'hidden', decidedAt: now })
    .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), eq(recognitionRecipient.recognitionId, standing.row.id), eq(recognitionRecipient.personId, personId)))
    .returning({ id: recognitionRecipient.id });
  const row = await bump(ctx, standing.row, { removedAt: now });
  await recordAuditEvent(ctx, {
    action: 'recognition.recognition.hidden_by_recipient',
    subject: { kind: recognitionKind, id: row.id, personId },
    changes: [
      { table: recognitionRecognition, id: row.id, fields: [{ column: recognitionRecognition.removedAt, to: now }] },
      { table: recognitionRecipient, id: changed!.id, fields: [{ column: recognitionRecipient.publication, from: part.stored, to: 'hidden' }] },
    ],
  });
  await afterRemoval(ctx, row, [row.authorPersonId, ...standing.parts.map(part => part.personId)]);
  return row;
}

/** A recipient removes a Recognition they received, everywhere (send the version read). */
export const hideMine = defineCommand('recognition.hideMine', async (ctx, input: { id: Id }): Promise<{ readonly id: Id; readonly removed: true }> => {
  const viewer = await viewerOf(ctx);
  const standing = await visibleForChange(ctx, input.id);
  if (standing.role !== 'recipient') throw notYours('not_recipient');
  const row = await writeHide(ctx, standing, viewer);
  return { id: row.id, removed: true };
});

/** The author withdraws a Recognition, everywhere (send the version read). */
export const withdraw = defineCommand('recognition.withdraw', async (ctx, input: { id: Id }): Promise<{ readonly id: Id; readonly removed: true }> => {
  await viewerOf(ctx);
  const standing = await visibleForChange(ctx, input.id);
  if (standing.role !== 'author') throw notYours('not_author');
  const now = ctx.clock.now();
  const row = await bump(ctx, standing.row, { state: 'withdrawn', removedAt: now });
  await recordAuditEvent(ctx, {
    action: 'recognition.recognition.withdrawn',
    subject: { kind: recognitionKind, id: row.id, personId: row.authorPersonId },
    changes: [{ table: recognitionRecognition, id: row.id, fields: [{ column: recognitionRecognition.state, from: 'active', to: 'withdrawn' }] }],
  });
  await afterRemoval(ctx, row, [row.authorPersonId, ...standing.parts.map(part => part.personId)]);
  return { id: row.id, removed: true };
});
