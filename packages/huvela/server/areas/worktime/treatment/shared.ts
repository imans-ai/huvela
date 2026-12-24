/**
 * What the commands and reads of the `treatment` group share: the access subject of a
 * relationship, who is acting on it (the worker, their manager or a time specialist), refusals with
 * their copy keys, the dirty mark that makes the calculation read a changed day again, and the
 * fingerprint hash. Internal to the group.
 */
import { createHash } from 'node:crypto';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { type DirtyCause, markDirty } from '../results';
import type { TreatmentOrigin } from './schema';

/**
 * The area's own capability for the worker's and the manager's treatment writes: the self rule
 * writes about one's own relationships, the reporting line about current reports.
 */
export const REQUEST_CAPABILITY = 'huvela.time.request';
/** A time specialist's capability, through a Grant: applies treatment directly and answers Contests. */
export const TREAT_CAPABILITY = 'huvela.time.treat';
/** A time specialist's read of every request in the Grant's population. */
export const VIEW_CAPABILITY = 'huvela.time.view';

/** The access subject of one relationship: who it is about and where it is employed. */
export interface RelationshipSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/** A refusal with its copy key under `huvela.worktime.treatment.errors`, naming the field when there is one. */
export function refusal(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'not_found', rule: string, field: string | null = null): HuvelaError {
  const i18nKey = `huvela.worktime.treatment.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    message: `worktime treatment: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** The subject of a relationship, or `not_found`. */
export async function relationshipSubject(ctx: OperationContext, relationshipId: Id): Promise<RelationshipSubject> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts) throw refusal('not_found', 'relationship_not_found', 'relationshipId');
  return { relationshipId: facts.relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, start: facts.start, end: facts.end };
}

/** The Host User (or the user a machine principal acts for) acting. */
export function actorId(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
}

const accessSubject = (subject: RelationshipSubject) => ({ personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId });

/**
 * Who is acting on a relationship's time, checked through the access module: the worker themself
 * (the self rule of `huvela.time.request`), a holder of `huvela.time.treat` whose Grant covers the
 * relationship, or their manager (the reporting line of `huvela.time.request`). Anyone else is
 * refused. A specialist acting on their own day acts as the worker.
 */
export async function actingAs(ctx: OperationContext, subject: RelationshipSubject): Promise<TreatmentOrigin> {
  const me = await linkedPersonOf(ctx);
  if (me !== null && me === subject.personId) {
    await authorize(ctx, { capability: REQUEST_CAPABILITY, subject: accessSubject(subject), classes: ['time'], selfOnly: true });
    return 'worker';
  }
  if (ctx.can(TREAT_CAPABILITY)) {
    try {
      await authorize(ctx, { capability: TREAT_CAPABILITY, subject: accessSubject(subject), classes: ['time'] });
      return 'hr';
    }
    catch (error) {
      if (!HuvelaError.is(error, 'no_access')) throw error;
    }
  }
  await authorize(ctx, { capability: REQUEST_CAPABILITY, subject: accessSubject(subject), classes: ['time'] });
  return 'manager';
}

/** Checks a time specialist's write about a relationship (`huvela.time.treat` through a Grant). */
export async function authorizeSpecialist(ctx: OperationContext, subject: RelationshipSubject): Promise<void> {
  await authorize(ctx, { capability: TREAT_CAPABILITY, subject: accessSubject(subject), classes: ['time'] });
}

/** Checks the worker's own write about their relationship. */
export async function authorizeWorker(ctx: OperationContext, subject: RelationshipSubject): Promise<void> {
  const me = await linkedPersonOf(ctx);
  if (me === null || me !== subject.personId) throw refusal('no_access', 'only_the_worker_contests');
  await authorize(ctx, { capability: REQUEST_CAPABILITY, subject: accessSubject(subject), classes: ['time'], selfOnly: true });
}

/** A trimmed text, `null` when blank; refused when longer than `max`. */
export function cleanText(value: string | null | undefined, field: string, max = 2000): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return null;
  if (text.length > max) throw refusal('invalid_input', 'text_too_long', field);
  return text;
}

/** SHA-256 in lowercase hex over a canonical text. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Tells the calculation that a day's treatment changed (an application, or a request that starts or
 * stops waiting): the `results` group marks it dirty and recomputes it, so that the Day Result shows
 * the applied treatment and the `pending_treatment` and `open_contest` findings come and go.
 */
export async function touchDay(ctx: CommandContext, input: { relationshipId: Id; legalEntityId: Id; day: LocalDate; cause: DirtyCause }): Promise<void> {
  await markDirty(ctx, { relationshipId: input.relationshipId, legalEntityId: input.legalEntityId, from: input.day, to: input.day, cause: input.cause });
}
