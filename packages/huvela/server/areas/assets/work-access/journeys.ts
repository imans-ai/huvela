/**
 * The work-access side of the `journeys` area's registries, with the shapes the journeys area
 * declares; composition registers them.
 *
 * - `assets.provide_work_access`: one Work Access per Work Resource line of the Kits for the
 *   relationship, pre-approved (the Kit is the Organization's decision) and waiting for a person or
 *   a provider to activate it after Cleared to Start. Done when none is still requested or
 *   approved. Reversal requests the removal of what was activated (`needs_human` until someone
 *   confirms it) and cancels the rest.
 * - `assets.revoke_work_access`: a removal per active Work Access of the relationship, for the
 *   instant the case gives (`removeAt`; default the end of the Reference Date). Done when every one
 *   is confirmed; a failed removal keeps it open. Reversal: nothing confirmed can be undone, so it
 *   answers `needs_human` when something was removed and `nothing_to_reverse` otherwise.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import type { Holding, HoldingsSourceDefinition, JourneyActionDefinition, JourneyActionStart } from '../../../kernel/tasks';
import { resolveKitFor } from '../equipment/kits';
import { openAccess, writeRemovalRequest } from './records';
import { assetsWorkAccess, assetsWorkResource } from './schema';

const refOf = (input: JourneyActionStart) => `${input.journeyId}:${input.itemKey}`;

async function accessesOf(ctx: Parameters<JourneyActionDefinition['status']>[0], ref: string) {
  return ctx.tx.select().from(assetsWorkAccess)
    .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.journeyRef, ref)));
}

export const provideWorkAccessAction: JourneyActionDefinition = {
  key: 'assets.provide_work_access',
  owner: 'assets',
  statutory: false,
  params: {},
  async start(ctx, input) {
    const ref = refOf(input);
    if ((await accessesOf(ctx, ref)).length > 0) return ref;
    const today = Instant.inZone(ctx.clock.now(), TimeZone.utc).date;
    const date = typeof input.referenceDate === 'string' && LocalDate.is(input.referenceDate) ? input.referenceDate : today;
    const resolution = await resolveKitFor(ctx, { relationshipId: input.relationshipId, date });
    for (const line of resolution.lines) {
      if (line.kind !== 'work_resource') continue;
      const [held] = await ctx.tx.select({ id: assetsWorkAccess.id }).from(assetsWorkAccess)
        .where(and(
          eq(assetsWorkAccess.organizationId, ctx.organization.id),
          eq(assetsWorkAccess.relationshipId, input.relationshipId),
          eq(assetsWorkAccess.workResourceId, line.workResourceId),
          inArray(assetsWorkAccess.state, ['requested', 'approved', 'active', 'removal_requested', 'removal_failed']),
        ));
      if (held) continue;
      await openAccess(ctx, { relationshipId: input.relationshipId, workResourceId: line.workResourceId, level: line.level, journeyRef: ref, preApproved: true });
    }
    return ref;
  },
  async status(ctx, ref) {
    const rows = await accessesOf(ctx, ref);
    return rows.some(row => row.state === 'requested' || row.state === 'approved') ? 'open' : 'done';
  },
  async reverse(ctx, ref, reason) {
    const rows = await accessesOf(ctx, ref);
    if (rows.length === 0) return 'nothing_to_reverse';
    let human = false;
    for (const row of rows) {
      if (row.state === 'requested' || row.state === 'approved') await writeRemovalRequest(ctx, { accessId: row.id, reason, authorized: true });
      else if (row.state === 'active' || row.state === 'removal_failed') {
        await writeRemovalRequest(ctx, { accessId: row.id, reason, authorized: true, journeyRef: `${ref}:reversal` });
        human = true;
      }
    }
    return human ? 'needs_human' : 'reversed';
  },
};

function removeAtOf(ctx: Parameters<JourneyActionDefinition['start']>[0], input: JourneyActionStart): Instant {
  const given = input.params.removeAt;
  if (typeof given === 'string' && Instant.is(given)) return given;
  const day = typeof input.referenceDate === 'string' && LocalDate.is(input.referenceDate) ? input.referenceDate : null;
  if (day === null) return ctx.clock.now();
  return Instant.fromLocal(LocalDate.addDays(day, 1), LocalTime.midnight, TimeZone.utc, 'compatible');
}

export const revokeWorkAccessAction: JourneyActionDefinition = {
  key: 'assets.revoke_work_access',
  owner: 'assets',
  statutory: false,
  params: { removeAt: 'text' },
  async start(ctx, input) {
    const ref = refOf(input);
    const at = removeAtOf(ctx, input);
    const rows = await ctx.tx.select().from(assetsWorkAccess)
      .where(and(
        eq(assetsWorkAccess.organizationId, ctx.organization.id),
        eq(assetsWorkAccess.relationshipId, input.relationshipId),
        inArray(assetsWorkAccess.state, ['requested', 'approved', 'active', 'removal_failed']),
      ));
    for (const row of rows) await writeRemovalRequest(ctx, { accessId: row.id, at, reason: 'relationship_ending', journeyRef: ref, authorized: true });
    return ref;
  },
  async status(ctx, ref) {
    const rows = await accessesOf(ctx, ref);
    return rows.some(row => row.state === 'removal_requested' || row.state === 'removal_failed') ? 'open' : 'done';
  },
  async reverse(ctx, ref) {
    const rows = await accessesOf(ctx, ref);
    return rows.some(row => row.state === 'removed') ? 'needs_human' : 'nothing_to_reverse';
  },
};

export const workAccessJourneyActions: readonly JourneyActionDefinition[] = [provideWorkAccessAction, revokeWorkAccessAction];

/** What a relationship holds as Work Access: every access not yet confirmed removed, with `revoke` proposed. */
export const workAccessHoldingsSource: HoldingsSourceDefinition = {
  kind: 'assets.work_access',
  owner: 'assets',
  dataClass: 'employment',
  async find(ctx, input) {
    const rows = await ctx.tx.select().from(assetsWorkAccess)
      .where(and(
        eq(assetsWorkAccess.organizationId, ctx.organization.id),
        eq(assetsWorkAccess.relationshipId, input.relationshipId),
        inArray(assetsWorkAccess.state, ['approved', 'active', 'removal_requested', 'removal_failed']),
      ));
    if (rows.length === 0) return [];
    const resources = new Map((await ctx.tx.select().from(assetsWorkResource)
      .where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), inArray(assetsWorkResource.id, rows.map(row => row.workResourceId))))).map(row => [row.id, row]));
    return rows.map((row): Holding => {
      const resource = resources.get(row.workResourceId);
      const level = resource?.levels.find(item => item.code === row.level)?.label ?? row.level;
      return { kind: 'assets.work_access', label: `${resource?.name ?? ''} (${level})`, ref: row.id, command: 'assets.requestRemoval', proposedAction: 'revoke', due: row.removeAt };
    });
  },
};
