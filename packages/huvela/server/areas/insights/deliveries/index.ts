/**
 * Operation group `deliveries` of the `insights` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/insights/index.ts`), which lists one line
 * per group.
 */
import { and, eq } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { insightsSchedule } from './schema';
import { type ScheduleInput, createSchedule, owned, ownedSchedules, pause, runSchedule } from './schedules';

export { registerScheduleAuthority } from './authority';
export { alertNotice, definitionNotice, deliveryNotice, pausedNotice } from './notices';
export { alertFiringKind, deliveryRunWork, scheduleKind } from './schedules';

export const scheduleDelivery = defineCommand('insights.scheduleDelivery', (ctx, input: ScheduleInput) => createSchedule(ctx, input, null));
export const deliveries = defineQuery('insights.deliveries', (ctx, _input: Record<string, never>) => ownedSchedules(ctx, 'delivery'));
export const pauseDelivery = defineCommand('insights.pauseDelivery', async (ctx, id: Id) => {
  const [row] = await ctx.tx.select().from(insightsSchedule).where(and(owned(ctx, 'delivery'), eq(insightsSchedule.id, id))).for('update');
  if (!row) throw new HuvelaError('not_found');
  ctx.expectVersion(row.version);
  return pause(ctx, row, 'manual');
});

export const runDelivery = (ctx: Parameters<typeof runSchedule>[0], input: Parameters<typeof runSchedule>[1]) => runSchedule(ctx, input, 'delivery');
