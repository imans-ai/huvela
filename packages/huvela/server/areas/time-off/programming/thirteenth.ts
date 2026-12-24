/**
 * The January election of the 13th-salary advance with vacation: a small record of the Brazil part
 * of the area, one per relationship and year, opened by the worker during the month the Country
 * Pack names. A vacation starting that year cites it (`thirteenthAdvance` on the programming) and
 * payroll reads the flag. It sits behind `thirteenthAdvance(ctx, { relationshipId, year })`, so the
 * record can move to payroll without changing a caller.
 *
 * The worker records it for themself; HR may record one a worker made on paper (`huvela.time_off.manage`).
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { MANAGE, REQUEST, authorizeAbout } from '../entitlements/access';
import { notFound, refuse } from './errors';
import { thirteenthAdvanceElected } from './events';
import { type RelationshipFacts, relationshipFacts, todayFor, vacationRulesFor } from './facts';
import { electionKind } from './kinds';
import { timeOffBrThirteenthAdvanceElection } from './schema';

type ElectionRow = typeof timeOffBrThirteenthAdvanceElection.$inferSelect;

export interface ElectionResult {
  readonly id: Id;
  readonly year: number;
  readonly state: 'requested' | 'withdrawn';
  readonly requestedOn: LocalDate;
  readonly version: number;
}

const resultOf = (row: ElectionRow): ElectionResult => ({ id: row.id, year: row.year, state: row.state, requestedOn: row.requestedOn, version: row.version });

/** Who may record it: the worker for themself, or HR for a paper request. */
async function authorizeElection(ctx: OperationContext, relationship: { id: Id; personId: Id; legalEntityId: Id }): Promise<void> {
  try {
    await authorizeAbout(ctx, { capability: REQUEST, relationship, selfOnly: true });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'no_permission')) throw error;
    await authorizeAbout(ctx, { capability: MANAGE, relationship });
  }
}

async function audit(ctx: CommandContext, row: ElectionRow, action: string): Promise<void> {
  await recordAuditEvent(ctx, {
    action: `time-off.thirteenth_advance.${action}`,
    subject: { kind: electionKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
    changes: [{ table: timeOffBrThirteenthAdvanceElection, id: row.id, fields: [{ column: timeOffBrThirteenthAdvanceElection.state, to: row.state }, timeOffBrThirteenthAdvanceElection.year] }],
  });
}

/** Records the election of the current year, inside the window the pack names. */
export const electThirteenthAdvance = defineCommand('time-off.electThirteenthAdvance', async (ctx, input: { relationshipId: Id; requestedOn?: LocalDate | null; id?: Id }): Promise<ElectionResult> => {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const today = await todayFor(ctx, employment.legalEntityId);
  const relationship = await relationshipFacts(ctx, input.relationshipId, today);
  await authorizeElection(ctx, relationship);
  return elect(ctx, relationship, today, input);
});

/**
 * The demo's election, whose loader holds no Grant: the same rules, with the loader's authority.
 * For `server/areas/time-off/pack-br/demo.ts` only.
 */
export async function seedThirteenthAdvance(ctx: CommandContext, input: { relationshipId: Id; requestedOn: LocalDate; id?: Id }): Promise<ElectionResult> {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const today = await todayFor(ctx, employment.legalEntityId);
  return elect(ctx, await relationshipFacts(ctx, input.relationshipId, today), today, input);
}

async function elect(ctx: CommandContext, relationship: RelationshipFacts, today: LocalDate, input: { requestedOn?: LocalDate | null; id?: Id }): Promise<ElectionResult> {
  const requestedOn = input.requestedOn ?? today;
  if (LocalDate.compare(requestedOn, today) > 0) throw refuse('invalid_input', 'requested_in_future', ['requestedOn']);
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, requestedOn);
  const year = LocalDate.parts(requestedOn).year;
  const window = rules?.thirteenthAdvance({ year, on: requestedOn }) ?? null;
  if (!window) throw refuse('domain_rule_violated', 'regime_unsupported');
  if (!window.open) throw refuse('domain_rule_violated', 'election_window_closed', null, { from: window.from, to: window.to });
  const [existing] = await ctx.tx.select().from(timeOffBrThirteenthAdvanceElection)
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.relationshipId, relationship.id), eq(timeOffBrThirteenthAdvanceElection.year, year)))
    .for('update');
  let row: ElectionRow;
  if (existing) {
    if (existing.state === 'requested') return resultOf(existing);
    [row] = await ctx.tx.update(timeOffBrThirteenthAdvanceElection)
      .set({ state: 'requested', requestedOn, version: existing.version + 1 })
      .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.id, existing.id)))
      .returning() as [ElectionRow];
  }
  else {
    [row] = await ctx.tx.insert(timeOffBrThirteenthAdvanceElection).values({
      organizationId: ctx.organization.id,
      id: input.id ?? newId(),
      relationshipId: relationship.id,
      personId: relationship.personId,
      legalEntityId: relationship.legalEntityId,
      year,
      requestedOn,
      state: 'requested',
    }).returning() as [ElectionRow];
  }
  await publish(ctx, thirteenthAdvanceElected, {
    subject: { kind: electionKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { electionId: row.id, relationshipId: row.relationshipId, year, state: 'requested' },
  });
  await audit(ctx, row, 'elected');
  return resultOf(row);
}

/** Withdraws the election while its window is open. */
export const withdrawThirteenthAdvance = defineCommand('time-off.withdrawThirteenthAdvance', async (ctx, input: { electionId: Id }): Promise<ElectionResult> => {
  const [row] = await ctx.tx.select().from(timeOffBrThirteenthAdvanceElection)
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.id, input.electionId)))
    .for('update');
  if (!row) throw refuse('domain_rule_violated', 'election_unknown');
  ctx.expectVersion(row.version);
  await authorizeElection(ctx, { id: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId });
  const today = await todayFor(ctx, row.legalEntityId);
  const rules = await vacationRulesFor(ctx, row.legalEntityId, today);
  if (!rules?.thirteenthAdvance({ year: row.year, on: today })?.open) throw refuse('domain_rule_violated', 'election_window_closed');
  const [updated] = await ctx.tx.update(timeOffBrThirteenthAdvanceElection)
    .set({ state: 'withdrawn', version: row.version + 1 })
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.id, row.id)))
    .returning() as [ElectionRow];
  await publish(ctx, thirteenthAdvanceElected, {
    subject: { kind: electionKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { electionId: row.id, relationshipId: row.relationshipId, year: row.year, state: 'withdrawn' },
  });
  await audit(ctx, updated, 'withdrawn');
  return resultOf(updated);
});

/** Whether a relationship asked for the advance in a year: the one read payroll and the vacation flow use. */
export const thirteenthAdvance = defineQuery('time-off.thirteenthAdvance', async (ctx, input: { relationshipId: Id; year: number }): Promise<ElectionResult | null> => {
  const [row] = await ctx.tx.select().from(timeOffBrThirteenthAdvanceElection)
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.relationshipId, input.relationshipId), eq(timeOffBrThirteenthAdvanceElection.year, input.year)));
  return row && row.state === 'requested' ? resultOf(row) : null;
});
