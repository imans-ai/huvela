/**
 * Residence and work permits that run out: the due-work kind `people.immigrationExpiring` (the
 * log's `people.immigration_expiring`; the scheduler refuses an underscore), due the lead time
 * before a permit's last day, and the people list's worklist
 * `identity-personal-data.immigration_expiring`, which computes the same condition at read time so
 * a stalled tick still shows it.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../../kernel/time';
import { personToday } from '../persons/kinds';
import type { PeopleListWorklist } from '../persons/ports';
import { immigrationKind } from './kinds';
import { peopleImmigration } from './schema';

/** How long before its last day a permit is flagged. */
export const IMMIGRATION_LEAD_DAYS = 60;
export const IMMIGRATION_EXPIRING = 'identity-personal-data.immigration_expiring';

export const immigrationExpiringWork = defineWorkKind('people.immigrationExpiring', z.object({ personId: Id.schema, immigrationId: Id.schema }));

const key = (personId: Id) => `immigration-expiring:${personId}`;

/** Schedules (or moves) the notice for the Person's newest permit; a permit with no end cancels it. */
export async function watchImmigration(ctx: CommandContext, input: { personId: Id; immigrationId: Id; validTo: LocalDate | null }): Promise<void> {
  if (input.validTo === null) {
    await cancel(ctx, immigrationExpiringWork, { key: key(input.personId) });
    return;
  }
  await schedule(ctx, immigrationExpiringWork, {
    subject: { kind: immigrationKind, id: input.immigrationId },
    key: key(input.personId),
    due: { date: LocalDate.addDays(input.validTo, -IMMIGRATION_LEAD_DAYS), timeZone: TimeZone.utc },
    payload: { personId: input.personId, immigrationId: input.immigrationId },
  });
}

/** Records that the permit is about to run out, when it is still the Person's current one. */
export async function onImmigrationExpiring(ctx: CommandContext, work: DueWork<{ personId: Id; immigrationId: Id }>): Promise<void> {
  const [row] = await ctx.tx.select().from(peopleImmigration)
    .where(sql`${peopleImmigration.organizationId} = ${ctx.organization.id} and ${peopleImmigration.id} = ${work.payload.immigrationId}`)
    .limit(1);
  if (!row || row.replacedAt !== null || row.validTo === null) return;
  await recordAuditEvent(ctx, {
    action: 'people.immigration.expiring',
    subject: { kind: immigrationKind, id: row.id, personId: row.personId },
  });
}

/** The condition of the worklist over a Person id column: a current permit whose last day is within the lead time (or past). */
export function immigrationExpiringCondition(ctx: OperationContext, person: AnyPgColumn): SQL {
  const until = LocalDate.addDays(personToday(ctx), IMMIGRATION_LEAD_DAYS);
  return sql`exists (select 1 from ${peopleImmigration} where ${peopleImmigration.organizationId} = ${ctx.organization.id} and ${peopleImmigration.personId} = ${person} and ${peopleImmigration.replacedAt} is null and ${peopleImmigration.validTo} is not null and ${peopleImmigration.validTo} <= ${until})`;
}

export const immigrationExpiring: PeopleListWorklist = {
  id: IMMIGRATION_EXPIRING,
  condition: (ctx, { person }) => immigrationExpiringCondition(ctx, person),
};
