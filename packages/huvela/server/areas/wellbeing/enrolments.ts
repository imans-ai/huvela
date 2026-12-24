import { and, asc, eq, gte } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../kernel/access';
import { audienceMatches } from '../../kernel/audience';
import { recordAuditEvent } from '../../kernel/audit';
import { HuvelaError } from '../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people, relationshipFacts } from '../../kernel/people-port';
import { ROSTER, VIEW, enrolmentKind, refuse, requirePermission, wellbeingToday } from './model';
import { disposalCutoff, findProgramme, matches } from './programmes';
import { disposalDate } from './retention';
import { wellbeingEnrolment as rows, wellbeingProgramme as programmes } from './schema';

const belongs = (ctx: OperationContext) => eq(rows.organizationId, ctx.organization.id);
const subject = { person: rows.personId, relationship: rows.relationshipId, legalEntity: rows.legalEntityId };

export const myEnrolments = defineQuery('wellbeing.myEnrolments', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, VIEW);
  return (await readWithAccess(ctx, {
    capability: VIEW, subjectKind: enrolmentKind, subject, tables: rows, selfOnly: true,
    query: ({ where, select }) => ctx.tx.select({ ...select, id: rows.id, programmeId: rows.programmeId, state: rows.state, title: programmes.title })
      .from(rows).innerJoin(programmes, and(eq(programmes.organizationId, rows.organizationId), eq(programmes.id, rows.programmeId)))
      .where(and(belongs(ctx), where, gte(programmes.endsOn, disposalCutoff(ctx))))
      .orderBy(asc(programmes.title), asc(rows.id)),
  })).map(({ id, programmeId, state, title }) => ({ id, programmeId, state, title }));
});

export const roster = defineQuery('wellbeing.roster', async (ctx, { programmeId }: { programmeId: Id }) => {
  requirePermission(ctx, ROSTER);
  const row = await findProgramme(ctx, programmeId);
  if (row.kind !== 'enrolment' || wellbeingToday(ctx) >= disposalDate(row.endsOn)) return [];
  const visible = (await readWithAccess(ctx, {
    capability: ROSTER, subjectKind: enrolmentKind, subject, tables: rows, logAllClasses: true,
    describe: { programmeId },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: rows.id, personId: rows.personId, state: rows.state })
      .from(rows).where(and(belongs(ctx), eq(rows.programmeId, programmeId), where)).orderBy(asc(rows.id)),
  })).filter(item => item.allowedBy.rule === 'grant' && item.personId !== undefined);
  const names = await people(ctx).displayNames(ctx, { personIds: visible.flatMap(item => item.personId ? [item.personId] : []), purpose: 'everyday' });
  return visible.map(({ id, personId, state }) => ({ id, personId, state, name: personId ? names.get(personId) ?? null : null }));
});

function change(action: 'enrol' | 'withdraw') {
  return defineCommand(`wellbeing.${action}`, async (ctx, { programmeId }: { programmeId: Id }) => {
    requirePermission(ctx, VIEW);
    const personId = await linkedPersonOf(ctx);
    if (!personId) throw new HuvelaError('no_access');
    const programme = await findProgramme(ctx, programmeId, true);
    if (programme.kind !== 'enrolment') refuse('not_enrolment');
    const on = wellbeingToday(ctx);
    const [current] = await ctx.tx.select().from(rows).where(and(belongs(ctx), eq(rows.programmeId, programmeId), eq(rows.personId, personId)));
    let state: typeof rows.$inferSelect['state'];
    let relationship: Pick<typeof rows.$inferSelect, 'relationshipId' | 'legalEntityId'> | undefined = current;
    if (action === 'enrol') {
      if (on < programme.startsOn || on > programme.endsOn) throw new HuvelaError('not_found', { params: { subject: 'wellbeing_programme' } });
      const facts = await relationshipFacts(ctx, { on, personIds: [personId] });
      let match: typeof facts[number] | undefined;
      for (const fact of [...facts].sort((a, b) => a.relationshipId.localeCompare(b.relationshipId))) {
        if (await audienceMatches(ctx, { version: programme.audienceVersionId, on, relationshipId: fact.relationshipId })) {
          match = fact;
          break;
        }
      }
      if (!match) throw new HuvelaError('not_found', { params: { subject: 'wellbeing_programme' } });
      relationship = match;
      if (current && current.state !== 'withdrawn') refuse('already_enrolled');
      const enrolled = await ctx.tx.$count(rows, and(belongs(ctx), eq(rows.programmeId, programmeId), eq(rows.state, 'enrolled')));
      state = enrolled < (programme.capacity ?? 0) ? 'enrolled' : 'waiting';
    }
    else {
      if (!current || current.state === 'withdrawn' || on >= disposalDate(programme.endsOn)) throw new HuvelaError('not_found', { params: { subject: enrolmentKind } });
      state = 'withdrawn';
    }
    if (!relationship) throw new HuvelaError('not_found', { params: { subject: enrolmentKind } });
    const { relationshipId, legalEntityId } = relationship;
    const [saved] = await ctx.tx.insert(rows).values({ organizationId: ctx.organization.id, personId, programmeId, state, relationshipId, legalEntityId })
      .onConflictDoUpdate({ target: [rows.organizationId, rows.programmeId, rows.personId], set: { state, relationshipId, legalEntityId } }).returning({ id: rows.id });
    if (!saved) throw new Error('Enrolment write returned no row');
    if (action === 'withdraw' && current?.state === 'enrolled' && on <= programme.endsOn) {
      const waiting = await ctx.tx.select({ id: rows.id, personId: rows.personId }).from(rows)
        .where(and(belongs(ctx), eq(rows.programmeId, programmeId), eq(rows.state, 'waiting'))).orderBy(asc(rows.createdAt), asc(rows.id));
      for (const candidate of waiting) {
        if (!await matches(ctx, programme, candidate.personId)) continue;
        await ctx.tx.update(rows).set({ state: 'enrolled' }).where(and(belongs(ctx), eq(rows.id, candidate.id)));
        break;
      }
    }
    // Never record Person ids or attendance details in the durable audit payload.
    await recordAuditEvent(ctx, { action: `wellbeing.enrolment.${action === 'enrol' ? 'requested' : 'withdrawn'}`, subject: { kind: enrolmentKind, id: saved.id } });
    return { id: saved.id, programmeId, state };
  });
}

export const enrol = change('enrol');
export const withdraw = change('withdraw');
