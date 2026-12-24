/**
 * Operation group `mentoring` of the `learning` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/learning/index.ts`), which lists one line
 * per group.
 */
import { and, eq, gte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { audienceMatches, defineAudience } from '../../../kernel/audience';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { mentoringSeries } from './ports';
import { learningMentoringProgramme as programmes, learningMentoringRelationship as pairs, learningMentoringSignup as signups, mentoringRoles } from './schema';

export const mentoringCapability = 'huvela.learning.request';
export const mentoringKind = defineSubjectKind('mentoring_relationship');
export const mentoringProgrammeKind = defineSubjectKind('mentoring_programme');
export const mentoringRetention = defineItemClock({
  key: 'learning.mentoring_relationship', activity: 'learning.mentoring', itemKind: mentoringKind,
  triggers: [{ field: 'dispose_on', afterDays: 0 }],
  async dispose(ctx, { item }) {
    await ctx.tx.delete(pairs).where(and(eq(pairs.organizationId, ctx.organization.id), eq(pairs.id, item.id)));
  },
});
const day = (ctx: OperationContext) => today(ctx.clock, TimeZone.parse('UTC'));
const denied = () => new HuvelaError('no_access');
const refused = (rule: string) => new HuvelaError('domain_rule_violated', { details: { rule } });
const scope = (ctx: OperationContext, table: typeof pairs | typeof programmes | typeof signups) => eq(table.organizationId, ctx.organization.id);
const words = z.string().trim().min(1).max(2000);
const topics = z.array(words).max(30).default([]);
export const mentoringProgrammeInput = z.object({ programmeId: Id.schema.optional(), ownerRelationshipId: Id.schema, name: words, purpose: words, startsOn: LocalDate.schema, endsOn: LocalDate.schema, topics, audience: z.unknown().optional() });
export const signUpInput = z.object({ programmeId: Id.schema, relationshipId: Id.schema, role: z.enum(mentoringRoles), topics });
export const mentoringProposalInput = z.object({ programmeId: Id.schema.optional(), mentorRelationshipId: Id.schema, menteeRelationshipId: Id.schema, goals: topics });
export const decisionInput = z.object({ pairId: Id.schema, relationshipId: Id.schema });
const meetingInput = decisionInput.extend({ on: LocalDate.schema });

async function employment(ctx: OperationContext, relationshipId: Id) {
  const record = await people(ctx).employment(ctx, { relationshipId });
  const on = day(ctx);
  if (!record || record.start > on || (record.end && record.end < on)) throw new HuvelaError('not_found');
  return record;
}

async function actor(ctx: OperationContext) {
  const person = await linkedPersonOf(ctx);
  if (!person || !ctx.can(mentoringCapability)) throw denied();
  return person;
}

async function self(ctx: OperationContext, relationshipId: Id) {
  const record = await employment(ctx, relationshipId);
  if (record.personId !== await actor(ctx)) throw denied();
  return record;
}

async function auditPair(ctx: CommandContext, row: typeof pairs.$inferSelect, action: string) {
  await recordAuditEvent(ctx, { action: `learning.mentoring.${action}`, subject: { kind: mentoringKind, id: row.id, personId: row.mentee, legalEntityId: row.legalEntityId },
    changes: [{ table: pairs, id: row.id, fields: [pairs.state, pairs.goals, pairs.mentorAcceptedOn, pairs.menteeAcceptedOn, pairs.startsOn, pairs.endsOn, pairs.datesMet, pairs.seriesId] }] });
}

export const saveProgramme = defineCommand('learning.saveProgramme', async (ctx, raw: z.input<typeof mentoringProgrammeInput>) => {
  const { programmeId, ownerRelationshipId, audience, ...input } = mentoringProgrammeInput.parse(raw);
  const owner = await self(ctx, ownerRelationshipId);
  if (!ctx.can('huvela.learning.manage') || input.startsOn > input.endsOn) throw denied();
  const where = programmeId ? and(scope(ctx, programmes), eq(programmes.id, programmeId)) : undefined;
  const [prior] = where ? await ctx.tx.select().from(programmes).where(where).for('update') : [];
  if (programmeId && (!prior || prior.ownerPersonId !== owner.personId)) throw denied();
  ctx.expectVersion(prior?.version ?? 0);
  const audienceVersionId = audience === undefined
    ? prior?.audienceVersionId
    : audience === null
      ? null
      : (await defineAudience(ctx, { owner: 'learning', definition: audience })).version;
  const [saved] = prior
    ? await ctx.tx.update(programmes).set({ ...input, audienceVersionId, version: prior.version + 1 }).where(where).returning()
    : await ctx.tx.insert(programmes).values({ ...input, audienceVersionId, organizationId: ctx.organization.id, ownerPersonId: owner.personId }).returning();
  if (!saved) throw refused('programme_changed');
  await recordAuditEvent(ctx, { action: 'learning.mentoring.programme_saved', subject: { kind: mentoringProgrammeKind, id: saved.id, personId: owner.personId },
    changes: [{ table: programmes, id: saved.id, fields: [programmes.name, programmes.purpose, programmes.startsOn, programmes.endsOn, programmes.topics, programmes.ownerPersonId, programmes.audienceVersionId] }] });
  return saved;
});

export const signUp = defineCommand('learning.mentoringSignUp', async (ctx, raw: z.input<typeof signUpInput>) => {
  const { relationshipId, ...input } = signUpInput.parse(raw);
  const member = await self(ctx, relationshipId);
  const [programme] = await ctx.tx.select().from(programmes).where(and(scope(ctx, programmes), eq(programmes.id, input.programmeId))).for('update');
  if (!programme || programme.endsOn < day(ctx)) throw refused('programme_closed');
  if (programme.audienceVersionId && !await audienceMatches(ctx, { version: programme.audienceVersionId, relationshipId, on: day(ctx) })) throw denied();
  const [saved] = await ctx.tx.insert(signups).values({ ...input, organizationId: ctx.organization.id, personId: member.personId })
    .onConflictDoUpdate({ target: [signups.organizationId, signups.programmeId, signups.personId, signups.role], set: { topics: input.topics } }).returning();
  if (!saved) throw refused('signup_changed');
  await recordAuditEvent(ctx, { action: 'learning.mentoring.signed_up', subject: { kind: mentoringProgrammeKind, id: programme.id, ...member },
    changes: [{ table: signups, id: saved.id, fields: [signups.personId, signups.topics, signups.role] }] });
  return saved;
});

export const proposePair = defineCommand('learning.proposePair', async (ctx, raw: z.input<typeof mentoringProposalInput>) => {
  const input = mentoringProposalInput.parse(raw);
  const who = await actor(ctx);
  const mentor = await employment(ctx, input.mentorRelationshipId);
  const mentee = await employment(ctx, input.menteeRelationshipId);
  if (mentor.personId === mentee.personId) throw refused('same_participant');
  let owner: Id | undefined;
  if (input.programmeId) {
    const [programme] = await ctx.tx.select().from(programmes).where(and(scope(ctx, programmes), eq(programmes.id, input.programmeId))).for('update');
    if (!programme || programme.endsOn < day(ctx)) throw refused('programme_closed');
    owner = programme.ownerPersonId;
    if (programme.audienceVersionId) {
      for (const relationshipId of [mentor.relationshipId, mentee.relationshipId]) {
        if (!await audienceMatches(ctx, { version: programme.audienceVersionId, relationshipId, on: day(ctx) })) throw denied();
      }
    }
    const signed = await ctx.tx.select({ id: signups.id }).from(signups).where(and(scope(ctx, signups), eq(signups.programmeId, programme.id), or(
      and(eq(signups.personId, mentor.personId), eq(signups.role, 'mentor')), and(eq(signups.personId, mentee.personId), eq(signups.role, 'mentee')),
    )));
    if (signed.length !== 2) throw refused('pair_not_signed_up');
  }
  if (who !== mentor.personId && who !== mentee.personId && who !== owner) throw denied();
  const manager = await people(ctx).managerOf(ctx, { relationshipId: mentee.relationshipId, on: day(ctx) });
  const [row] = await ctx.tx.insert(pairs).values({ organizationId: ctx.organization.id, programmeId: input.programmeId,
    mentor: mentor.personId, mentee: mentee.personId, legalEntityId: mentee.legalEntityId, goals: input.goals, datesMet: [],
    lineManager: manager.relationshipId === mentor.relationshipId, state: 'proposed' }).onConflictDoNothing().returning();
  if (!row) throw refused('pair_exists');
  await auditPair(ctx, row, 'proposed');
  return row;
});

async function lockPair(ctx: CommandContext, input: z.output<typeof decisionInput>) {
  const member = await self(ctx, input.relationshipId);
  const where = and(scope(ctx, pairs), eq(pairs.id, input.pairId), or(eq(pairs.mentor, member.personId), eq(pairs.mentee, member.personId)));
  const [row] = await ctx.tx.select().from(pairs).where(where).for('update');
  if (!row) throw denied();
  ctx.expectVersion(row.version);
  return { member, row, where };
}

export const acceptPair = defineCommand('learning.acceptPair', async (ctx, raw: z.input<typeof decisionInput>) => {
  const { member, row, where } = await lockPair(ctx, decisionInput.parse(raw));
  const on = day(ctx);
  const isMentor = member.personId === row.mentor;
  if (row.state !== 'proposed' || (isMentor ? row.mentorAcceptedOn : row.menteeAcceptedOn)) throw refused('pair_not_pending');
  const mentorAcceptedOn = isMentor ? on : row.mentorAcceptedOn;
  const menteeAcceptedOn = isMentor ? row.menteeAcceptedOn : on;
  const ready = !!(mentorAcceptedOn && menteeAcceptedOn);
  const seriesId = ready ? await mentoringSeries()?.open(ctx, { kind: 'mentor', pairId: row.id, mentor: row.mentor, mentee: row.mentee, on }) : null;
  const [saved] = await ctx.tx.update(pairs).set({ mentorAcceptedOn, menteeAcceptedOn, startsOn: ready ? on : null,
    state: ready ? 'active' : 'proposed', seriesId: seriesId ?? null, version: row.version + 1 }).where(where).returning();
  if (!saved) throw refused('pair_changed');
  await auditPair(ctx, saved, 'accepted');
  return saved;
});

export const recordMentoringDate = defineCommand('learning.recordMentoringDate', async (ctx, raw: z.input<typeof meetingInput>) => {
  const input = meetingInput.parse(raw);
  const { row, where } = await lockPair(ctx, input);
  if (row.state !== 'active' || row.seriesId || !row.startsOn || input.on < row.startsOn || input.on > day(ctx)) throw refused('meeting_date_unavailable');
  const [saved] = await ctx.tx.update(pairs).set({ datesMet: [...new Set([...row.datesMet, input.on])].sort(), version: row.version + 1 }).where(where).returning();
  if (!saved) throw refused('pair_changed');
  await auditPair(ctx, saved, 'date_recorded');
  return saved;
});

export const closeRelationship = defineCommand('learning.closeMentoringRelationship', async (ctx, raw: z.input<typeof decisionInput>) => {
  const { row, where } = await lockPair(ctx, decisionInput.parse(raw));
  if (row.state !== 'active' && row.state !== 'proposed') throw refused('pair_closed');
  const on = day(ctx);
  const adapter = mentoringSeries();
  if (row.seriesId && !adapter) throw refused('mentor_series_unavailable');
  if (row.seriesId && adapter) await adapter.end(ctx, { seriesId: row.seriesId, on });
  const [saved] = await ctx.tx.update(pairs).set({ state: row.state === 'active' ? 'closed' : 'cancelled', endsOn: on, version: row.version + 1 }).where(where).returning();
  if (!saved) throw refused('pair_changed');
  await auditPair(ctx, saved, saved.state);
  await trackItem(ctx, { clock: mentoringRetention, item: { kind: mentoringKind, id: saved.id }, legalEntityId: saved.legalEntityId,
    personIds: [saved.mentor, saved.mentee], fields: { dispose_on: LocalDate.addMonths(on, 12) } });
  return saved;
});

export function mentoringMembers(ctx: OperationContext, personId: Id) {
  return sql`select ${pairs.id}, 'participant'::text, '-infinity'::date, null::date from ${pairs}
    where ${pairs.organizationId} = ${ctx.organization.id} and (${pairs.mentor} = ${personId} or ${pairs.mentee} = ${personId})
    union all select ${pairs.id}, 'programme_owner'::text, '-infinity'::date, null::date from ${pairs}
    join ${programmes} on ${pairs.programmeId} = ${programmes.id} and ${pairs.organizationId} = ${programmes.organizationId}
    where ${pairs.organizationId} = ${ctx.organization.id} and ${programmes.ownerPersonId} = ${personId}`;
}

export const mentoring = defineQuery('learning.mentoring', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(mentoringCapability)) throw denied();
  const who = await linkedPersonOf(ctx);
  if (!who) return { programmes: [], pairs: [], signups: [], relationshipId: null };
  const [ownRelationship] = await people(ctx).relationshipsOf(ctx, { personId: who, on: day(ctx) });
  const candidates = await ctx.tx.select({ id: programmes.id, name: programmes.name, purpose: programmes.purpose, topics: programmes.topics, startsOn: programmes.startsOn,
    endsOn: programmes.endsOn, version: programmes.version, owner: programmes.ownerPersonId, audience: programmes.audienceVersionId })
    .from(programmes).where(and(scope(ctx, programmes), or(eq(programmes.ownerPersonId, who), gte(programmes.endsOn, day(ctx))))).orderBy(programmes.name);
  const open = [];
  for (const { owner, audience, ...view } of candidates) {
    if (owner === who || !audience || await audienceMatches(ctx, { version: audience, personId: who, on: day(ctx) })) open.push({ ...view, owned: owner === who });
    if (open.length === 100) break;
  }
  const own = ctx.tx.select({ id: programmes.id }).from(programmes).where(and(scope(ctx, programmes), eq(programmes.ownerPersonId, who)));
  const applications = await ctx.tx.select({ id: signups.id, programmeId: signups.programmeId, role: signups.role, topics: signups.topics }).from(signups)
    .where(and(scope(ctx, signups), eq(signups.personId, who))).limit(100);
  const rows = await readWithAccess(ctx, {
    capability: mentoringCapability, subjectKind: mentoringKind, tables: pairs,
    subject: { person: pairs.mentee, legalEntity: pairs.legalEntityId, record: pairs.id },
    query: ({ where, select }) => ctx.tx.select({ id: pairs.id, state: pairs.state, startsOn: pairs.startsOn, endsOn: pairs.endsOn, version: pairs.version,
      programmeId: pairs.programmeId, lineManager: pairs.lineManager, mentorAcceptedOn: pairs.mentorAcceptedOn, menteeAcceptedOn: pairs.menteeAcceptedOn,
      mentor: pairs.mentor, mentee: pairs.mentee, goals: pairs.goals, datesMet: pairs.datesMet, seriesId: pairs.seriesId, ...select })
      .from(pairs).where(and(where, scope(ctx, pairs), or(eq(pairs.mentor, who), eq(pairs.mentee, who), sql`${pairs.programmeId} in (${own})`))).limit(100),
  });
  return {
    programmes: open,
    signups: applications,
    relationshipId: ownRelationship?.relationshipId ?? null,
    pairs: await Promise.all(rows.map(async (row) => {
      const participating = who === row.mentor || who === row.mentee;
      const { goals, datesMet, seriesId, mentor, mentee, ...view } = row;
      return { ...view, mentor, mentee, goals: participating ? goals : null, datesMet: participating ? datesMet : null, seriesId: participating ? seriesId : null,
        myRole: who === mentor ? 'mentor' as const : who === mentee ? 'mentee' as const : null,
        meetingCount: seriesId ? await mentoringSeries()?.meetingCount?.(ctx, { seriesId }) ?? null : datesMet?.length ?? 0 };
    })),
  };
});
