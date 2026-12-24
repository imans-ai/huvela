/**
 * Turning position management on (ADR 0017): one command that switches the Organization setting
 * on and runs the backfill. The backfill asks the people area (through `org.positionHolders`) for
 * every Assignment row in force on or after the switch day that references no Position, creates
 * one `open` Position per relationship and placement (unit, Job, Establishment; a relationship
 * whose later row moves it elsewhere gets a second Position), with the holder's full-time
 * equivalent as its capacity, and asks the people area to link each row to its Position. Readers
 * keep reading the Assignment, which now mirrors its Position.
 *
 * Idempotent: a second call finds nothing unlinked and changes nothing.
 */
import { and, eq, like } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { structureToday } from '../structure/kinds';
import { resolveStructure } from '../structure/resolve';
import { orgSetting } from '../structure/schema';
import { orgSettingKind, setPositionManagement } from '../structure/settings';
import { refusePosition } from './kinds';
import { type PositionLink, type UnlinkedAssignment, positionHolders } from './ports';
import { createPosition, positionManagementOn } from './positions';
import { orgPosition } from './schema';

/** The prefix of the numbers the backfill gives. */
const NUMBER_PREFIX = 'P-';

export interface BackfillResult {
  readonly enabled: true;
  /** The day position management starts. */
  readonly on: LocalDate;
  /** Positions created and Assignment rows linked by this call; both 0 when nothing was left to do. */
  readonly created: number;
  readonly linked: number;
  /** Assignment rows left unlinked because no Establishment was recorded for them. */
  readonly skipped: number;
}

/** The next free backfill numbers, `P-00001` on (also the numbers of Positions planned from a budget). */
export async function numberer(ctx: CommandContext): Promise<() => string> {
  const taken = await ctx.tx.select({ number: orgPosition.number }).from(orgPosition)
    .where(and(eq(orgPosition.organizationId, ctx.organization.id), like(orgPosition.number, `${NUMBER_PREFIX}%`)));
  let last = taken.reduce((max, row) => Math.max(max, Number(row.number.slice(NUMBER_PREFIX.length)) || 0), 0);
  return () => {
    last += 1;
    return `${NUMBER_PREFIX}${String(last).padStart(5, '0')}`;
  };
}

/** The rows that share a Position: one relationship, one unit, one Job, one Establishment. */
const placementKey = (row: UnlinkedAssignment) => `${row.relationshipId}|${row.unitId}|${row.jobId}|${row.establishmentId ?? ''}`;

/**
 * Switches position management on (from today, the UTC date) and backfills: one Position per
 * current placement, linked to its Assignment rows. Returns what it did; nothing on a second call.
 */
export const enablePositions = defineCommand('org.enablePositions', async (ctx, _input: Record<string, never>): Promise<BackfillResult> => {
  const on = structureToday(ctx);
  if (!(await positionManagementOn(ctx))) await setPositionManagement(ctx, { enabled: true });
  const answer = positionHolders();
  const rows = answer ? await answer.unlinked(ctx, { on }) : [];
  const placed = rows.filter((row): row is UnlinkedAssignment & { establishmentId: Id } => row.establishmentId !== null);
  const groups = new Map<string, (UnlinkedAssignment & { establishmentId: Id })[]>();
  for (const row of placed) groups.set(placementKey(row), [...(groups.get(placementKey(row)) ?? []), row]);

  const titles = await resolveStructure(ctx, { on, jobIds: [...new Set(placed.map(row => row.jobId))] });
  const next = await numberer(ctx);
  const links: PositionLink[] = [];
  let created = 0;
  for (const group of groups.values()) {
    const first = [...group].sort((a, b) => (a.from < b.from ? -1 : 1))[0];
    if (!first) continue;
    const id = newId();
    await createPosition(ctx, id, {
      number: next(),
      title: titles.jobs[first.jobId]?.label ?? first.jobId,
      unitId: first.unitId,
      jobId: first.jobId,
      establishmentId: first.establishmentId,
      capacity: first.fte,
      state: 'open',
      // A current row starts on the switch day; a later row's Position exists from the day it starts.
      validFrom: LocalDate.max(first.from, on),
    });
    created += 1;
    for (const row of group) links.push({ relationshipId: row.relationshipId, from: row.from, positionId: id });
  }
  const linked = answer && links.length > 0 ? await answer.link(ctx, { on, links }) : 0;
  if (linked !== links.length) throw refusePosition('domain_rule_violated', 'backfill_incomplete', null, { expected: String(links.length), linked: String(linked) });

  const [setting] = await ctx.tx.select({ id: orgSetting.id }).from(orgSetting).where(eq(orgSetting.organizationId, ctx.organization.id));
  await recordAuditEvent(ctx, {
    action: 'org.positions.backfilled',
    subject: { kind: orgSettingKind, id: setting!.id },
    reason: `created ${created}, linked ${linked}, skipped ${rows.length - placed.length}`,
  });
  return { enabled: true, on, created, linked, skipped: rows.length - placed.length };
});
