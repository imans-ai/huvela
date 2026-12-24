import { and, asc, eq, gte, lte } from 'drizzle-orm';
import type { z } from 'zod';
import { linkedPersonOf } from '../../kernel/access';
import { audienceMatches, defineAudience, parseAudienceDefinition } from '../../kernel/audience';
import { recordAuditEvent } from '../../kernel/audit';
import { HuvelaError } from '../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { schedule } from '../../kernel/scheduler';
import { LocalDate } from '../../kernel/time';
import { getExternalParty, listExternalParties } from '../people';
import { save } from './inputs';
import { MANAGE, VIEW, ZONE, ordinary, programmeKind, refuse, requirePermission, wellbeingToday } from './model';
import { ROSTER_DAYS, disposalDate, rosterDisposal } from './retention';
import { wellbeingProgramme as programmes } from './schema';

type Row = typeof programmes.$inferSelect;
const belongs = (ctx: OperationContext) => eq(programmes.organizationId, ctx.organization.id);
export const disposalCutoff = (ctx: OperationContext) => LocalDate.addDays(wellbeingToday(ctx), 1 - ROSTER_DAYS);

export async function findProgramme(ctx: OperationContext, id: Id, lock = false): Promise<Row> {
  const query = ctx.tx.select().from(programmes).where(and(belongs(ctx), eq(programmes.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: programmeKind } });
  return row;
}

function publicView(row: Row) {
  const { id, title, description, category, kind, startsOn, endsOn, link } = row;
  return { id, title, description, category, kind, startsOn, endsOn, link };
}

function manageView(row: Row) {
  const { providerId, capacity, audienceVersionId, version, collectionId, interestClosed } = row;
  return { ...publicView(row), providerId, capacity, audienceVersionId, version, interest: collectionId === null ? 'none' as const : interestClosed ? 'closed' as const : 'open' as const };
}

export function matches(ctx: OperationContext, row: Row, personId: Id) {
  return audienceMatches(ctx, { version: row.audienceVersionId, on: wellbeingToday(ctx), personId });
}

export const programmesFor = defineQuery('wellbeing.programmesFor', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, VIEW);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const on = wellbeingToday(ctx);
  const rows = await ctx.tx.select().from(programmes).where(and(belongs(ctx), lte(programmes.startsOn, on), gte(programmes.endsOn, on))).orderBy(asc(programmes.title), asc(programmes.id));
  const visible: ReturnType<typeof publicView>[] = [];
  // No open event, access-log write, redirect endpoint, or per-viewer link for confidential services.
  for (const row of rows) if (await matches(ctx, row, personId)) visible.push(publicView(row));
  return visible;
});

export const managedProgrammes = defineQuery('wellbeing.managedProgrammes', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, MANAGE);
  return (await ctx.tx.select().from(programmes).where(belongs(ctx)).orderBy(asc(programmes.title), asc(programmes.id))).map(manageView);
});

export const providerChoices = defineQuery('wellbeing.providerChoices', async (ctx, input: { search?: string }) => {
  requirePermission(ctx, MANAGE);
  const result = await listExternalParties(ctx, { role: 'assistance_provider', text: input.search });
  return result.parties.map(({ id, name }) => ({ id, name }));
});

export const saveProgramme = defineCommand('wellbeing.saveProgramme', async (ctx, raw: z.input<typeof save>) => {
  requirePermission(ctx, MANAGE);
  const parsed = save.safeParse(raw);
  if (!parsed.success) throw new HuvelaError('invalid_input');
  const { programmeId, audience, ...input } = parsed.data;
  if (input.kind !== 'information' && (input.kind === 'enrolment') !== ordinary(input.category)) refuse('category_kind');
  if (input.endsOn < input.startsOn) refuse('dates');
  if ((input.kind === 'enrolment') !== (input.capacity != null)) refuse('capacity');
  if (input.kind === 'confidential_service' && !input.link) refuse('contact');
  const current = programmeId ? await findProgramme(ctx, programmeId, true) : null;
  if (current) {
    ctx.expectVersion(current.version);
    // Never change the rules under an existing roster or an anonymous cohort.
    if (current.kind !== input.kind || current.category !== input.category) refuse('fixed_kind');
    if (current.kind === 'enrolment' && (input.capacity !== current.capacity || input.endsOn !== current.endsOn)) refuse('fixed_roster');
    if (current.collectionId !== null && audience !== undefined) refuse('interest_opened');
  }
  if (current?.providerId !== input.providerId) {
    const provider = await getExternalParty(ctx, { partyId: input.providerId });
    if (provider.archived || !provider.roles.includes('assistance_provider')) refuse('provider');
  }
  let audienceVersionId = current?.audienceVersionId;
  if (!audienceVersionId || audience !== undefined) {
    const definition = parseAudienceDefinition(audience);
    const criteria = [...definition.groups, ...definition.exclusions.groups].flat();
    if (definition.persons.length || definition.exclusions.persons.length
      || criteria.some(({ kind }) => !['legal_entity', 'establishment', 'unit', 'relationship_kind'].includes(kind))) refuse('audience');
    audienceVersionId = (await defineAudience(ctx, { definition, owner: 'wellbeing' })).version;
  }
  const values = { ...input, audienceVersionId, capacity: input.capacity ?? null, link: input.link ?? null };
  const [row] = current
    ? await ctx.tx.update(programmes).set({ ...values, version: current.version + 1 }).where(and(belongs(ctx), eq(programmes.id, current.id))).returning()
    : await ctx.tx.insert(programmes).values({ ...values, organizationId: ctx.organization.id }).returning();
  if (!row) throw new Error('Programme write returned no row');
  const subject = { kind: programmeKind, id: row.id };
  if (!current && row.kind === 'enrolment') await schedule(ctx, rosterDisposal, {
    subject, key: row.id, due: { date: disposalDate(row.endsOn), timeZone: ZONE }, payload: { programmeId: row.id },
  });
  await recordAuditEvent(ctx, { action: 'wellbeing.programme.saved', subject });
  return manageView(row);
});
