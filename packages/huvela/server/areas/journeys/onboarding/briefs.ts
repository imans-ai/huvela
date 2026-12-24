/**
 * The First-day Brief and the Buddy.
 *
 * - `saveBrief(ctx, { journeyId, ...fields })`: the manager or HR writes the brief of an onboarding
 *   Journey (a draft until released; a released brief may still be corrected, and the newcomer
 *   sees the correction).
 * - `releaseBrief(ctx, { journeyId })`: releases it to the newcomer (it then needs an arrival time
 *   and a place or a link); the newcomer is told. The Journey Item `journeys.first_day_brief` is
 *   done once it is released.
 * - `chooseBuddy(ctx, { journeyId, personId })`: the manager or HR binds the Journey Role `buddy`;
 *   the buddy's Tasks go to them and they see the journey card and the brief. The role ends with
 *   the Journey. The Journey Item `journeys.choose_buddy` is done once someone holds it.
 *
 * The Journey must be an open onboarding. Writers are its subject's line manager (with
 * `huvela.team.use`) or HR (`huvela.journeys.manage` and a Grant reaching the relationship
 * with `directory`, or `employment` for the buddy). The commands complete the item's Task when the
 * writer owns it.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { TimeZone } from '../../../kernel/time';
import { primaryReference } from '../engine/domain/model';
import { type JourneyRow, bindHolder, findJourney } from '../engine/journeys';
import { JOURNEYS_MANAGE } from '../engine/kinds';
import { type BriefInput, briefProblems } from './domain/model';
import { ACTIONS, BUDDY_ROLE, briefKind, noPermission, notFound, refuse } from './kinds';
import { briefReleasedType } from './notices';
import { journeysBrief } from './schema';
import { type Standing, standingOn, subjectOf } from './standing';
import { completeItemFor } from './tasks';

export type BriefRow = typeof journeysBrief.$inferSelect;

/** An open onboarding Journey, locked for a command. */
export async function onboardingJourney(ctx: OperationContext, journeyId: Id, options: { lock?: boolean; running?: boolean } = {}): Promise<JourneyRow> {
  const row = await findJourney(ctx, journeyId, { lock: options.lock ?? false }).catch(() => null);
  if (!row || row.kind !== 'onboarding') throw notFound('journey');
  if (options.running && row.state !== 'open') throw refuse('domain_rule_violated', 'journey_not_open');
  return row;
}

/** A writer of the brief: the line manager or HR. */
function assertWriter(standing: Standing): void {
  if (standing.manager || standing.hr) return;
  if (standing.subject || standing.buddy) throw refuse('no_access', 'not_the_manager');
  throw noPermission(JOURNEYS_MANAGE);
}

export async function briefOf(ctx: OperationContext, journeyId: Id, options: { lock?: boolean } = {}): Promise<BriefRow | null> {
  const query = ctx.tx.select().from(journeysBrief).where(and(eq(journeysBrief.organizationId, ctx.organization.id), eq(journeysBrief.journeyId, journeyId)));
  const [row] = await (options.lock ? query.for('update') : query);
  return row ?? null;
}

/** The brief of a Journey, created empty when the Journey Action starts (or the first save). */
export async function ensureBrief(ctx: CommandContext, row: JourneyRow): Promise<BriefRow> {
  const existing = await briefOf(ctx, row.id, { lock: true });
  if (existing) return existing;
  const [created] = await ctx.tx.insert(journeysBrief).values({ organizationId: ctx.organization.id, journeyId: row.id, ...subjectOf(row) }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.brief.created',
    subject: auditSubject(created!),
    changes: [{ table: journeysBrief, id: created!.id, fields: [journeysBrief.journeyId] }],
  });
  return created!;
}

export const auditSubject = (row: BriefRow) => ({
  kind: briefKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

const clean = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? '';
  return text === '' ? null : text;
};

function isTimeZone(value: string): boolean {
  try {
    TimeZone.parse(value);
    return true;
  }
  catch {
    return false;
  }
}

export interface SaveBriefInput extends Partial<BriefInput> {
  readonly journeyId: Id;
}

function briefValues(input: Partial<BriefInput>): BriefInput {
  return {
    arrivalTime: clean(input.arrivalTime),
    timeZone: clean(input.timeZone),
    place: clean(input.place),
    link: clean(input.link),
    contactPersonId: clean(input.contactPersonId),
    contactNote: clean(input.contactNote),
    whatToBring: clean(input.whatToBring),
    agenda: clean(input.agenda),
    support: clean(input.support),
  };
}

function throwProblems(values: BriefInput, forRelease: boolean): void {
  const [first] = briefProblems(values, { forRelease });
  if (first) throw refuse('invalid_input', first.rule, [first.field]);
}

/** The fields of a stored brief, as the rules read them. */
export function fieldsOf(row: BriefRow): BriefInput {
  return {
    arrivalTime: row.arrivalTime,
    timeZone: row.timeZone,
    place: row.place,
    link: row.link,
    contactPersonId: row.contactPersonId,
    contactNote: row.contactNote,
    whatToBring: row.whatToBring,
    agenda: row.agenda,
    support: row.support,
  };
}

export interface BriefChanged {
  readonly journeyId: Id;
  readonly briefId: Id;
  readonly released: boolean;
  readonly version: number;
}

const briefChanged = (row: BriefRow): BriefChanged => ({ journeyId: row.journeyId, briefId: row.id, released: row.releasedAt !== null, version: row.version });

/** Writes a brief's fields (a draft, or a correction of a released brief), for the command and the demo. */
export async function writeBrief(ctx: CommandContext, journey: JourneyRow, brief: BriefRow, input: Partial<BriefInput>): Promise<BriefRow> {
  const values = briefValues(input);
  if (values.timeZone !== null && !isTimeZone(values.timeZone)) throw refuse('invalid_input', 'brief_time_zone', ['timeZone']);
  throwProblems(values, brief.releasedAt !== null);
  if (values.contactPersonId !== null && !(await people(ctx).displayNames(ctx, { personIds: [values.contactPersonId as Id], purpose: 'everyday' })).has(values.contactPersonId as Id)) {
    throw refuse('invalid_input', 'brief_contact_unknown', ['contactPersonId']);
  }
  const [after] = await ctx.tx.update(journeysBrief).set({
    ...values,
    contactPersonId: values.contactPersonId as Id | null,
    savedAt: ctx.clock.now(),
    savedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    version: brief.version + 1,
  }).where(and(eq(journeysBrief.organizationId, ctx.organization.id), eq(journeysBrief.id, brief.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.brief.saved',
    subject: auditSubject(after!),
    changes: [{
      table: journeysBrief,
      id: brief.id,
      fields: [
        journeysBrief.arrivalTime, journeysBrief.timeZone, journeysBrief.place, journeysBrief.link, journeysBrief.contactPersonId, journeysBrief.contactNote,
        journeysBrief.whatToBring, journeysBrief.agenda, journeysBrief.support,
      ],
    }],
  });
  return after!;
}

export const saveBrief = defineCommand('journeys.saveBrief', async (ctx, input: SaveBriefInput): Promise<BriefChanged> => {
  const journey = await onboardingJourney(ctx, input.journeyId, { lock: true, running: true });
  assertWriter(await standingOn(ctx, journey, { capability: JOURNEYS_MANAGE, classes: ['directory'] }));
  const brief = await ensureBrief(ctx, journey);
  ctx.expectVersion(brief.version);
  return briefChanged(await writeBrief(ctx, journey, brief, input));
});

/** Releases a brief to the newcomer and tells them, for the command and the demo. */
export async function publishBrief(ctx: CommandContext, journey: JourneyRow, brief: BriefRow): Promise<BriefRow> {
  if (brief.releasedAt !== null) throw refuse('domain_rule_violated', 'brief_released');
  throwProblems(fieldsOf(brief), true);
  const now = ctx.clock.now();
  const [after] = await ctx.tx.update(journeysBrief).set({ releasedAt: now, releasedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, version: brief.version + 1 })
    .where(and(eq(journeysBrief.organizationId, ctx.organization.id), eq(journeysBrief.id, brief.id))).returning();
  await emit(ctx, {
    type: briefReleasedType,
    recipients: [{ personId: journey.personId }],
    subject: { kind: briefKind, id: brief.id, personId: journey.personId, relationshipId: journey.relationshipId, legalEntityId: journey.legalEntityId },
    params: { startOn: journey.referenceDates[primaryReference(journey.kind)] ?? '' },
    key: `brief-released:${brief.id}`,
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.brief.released',
    subject: auditSubject(after!),
    changes: [{ table: journeysBrief, id: brief.id, fields: [{ column: journeysBrief.releasedAt, to: now }] }],
  });
  await completeItemFor(ctx, journey, ACTIONS.brief);
  return after!;
}

export const releaseBrief = defineCommand('journeys.releaseBrief', async (ctx, input: { journeyId: Id }): Promise<BriefChanged> => {
  const journey = await onboardingJourney(ctx, input.journeyId, { lock: true, running: true });
  assertWriter(await standingOn(ctx, journey, { capability: JOURNEYS_MANAGE, classes: ['directory'] }));
  const brief = await briefOf(ctx, journey.id, { lock: true });
  if (!brief) throw refuse('domain_rule_violated', 'brief_empty');
  ctx.expectVersion(brief.version);
  return briefChanged(await publishBrief(ctx, journey, brief));
});

export const chooseBuddy = defineCommand('journeys.chooseBuddy', async (ctx, input: { journeyId: Id; personId: Id }): Promise<{ journeyId: Id; personId: Id; version: number }> => {
  const journey = await onboardingJourney(ctx, input.journeyId, { lock: true, running: true });
  const standing = await standingOn(ctx, journey, { capability: JOURNEYS_MANAGE, classes: ['employment'] });
  assertWriter(standing);
  ctx.expectVersion(journey.version);
  if (input.personId === standing.personId && standing.manager) throw refuse('invalid_input', 'buddy_is_manager', ['personId']);
  if (!(await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' })).has(input.personId)) throw refuse('invalid_input', 'buddy_unknown', ['personId']);
  const after = await bindHolder(ctx, journey, { role: BUDDY_ROLE, personId: input.personId });
  await completeItemFor(ctx, after, ACTIONS.buddy);
  return { journeyId: journey.id, personId: input.personId, version: after.version };
});
