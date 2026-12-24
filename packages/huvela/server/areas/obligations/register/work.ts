/**
 * The generation of recurring obligations (Due Work `obligations.generate`, registered from the
 * group's composition file): each Legal Entity's month is opened once, and the handler schedules
 * the next month on the first day of the month after. The handler re-reads the definitions, so a
 * definition added meanwhile is picked up, and opening is idempotent by key.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type DueWork, schedule } from '../../../kernel/scheduler';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { refuse } from './errors';
import { obligationPeriodKind, obligationsToday } from './kinds';
import { generatePeriod } from './opening';
import { obligationsCalendar } from './schema';
import { generateWork } from './work-kinds';

/** Schedules the generation of a Legal Entity's month (idempotent by key). */
export async function scheduleGeneration(ctx: CommandContext, legalEntityId: Id, month: LocalDate): Promise<void> {
  const start = LocalDate.startOfMonth(month);
  await schedule(ctx, generateWork, {
    subject: { kind: obligationPeriodKind, id: legalEntityId },
    key: `obligations.generate:${legalEntityId}:${start}`,
    due: { date: start, timeZone: TimeZone.utc },
    payload: { legalEntityId, month: start },
  });
}

/** Opens a Legal Entity's month and schedules the next (a late run opens its own month only). */
export async function handleGenerate(ctx: CommandContext, work: DueWork<{ legalEntityId: Id; month: LocalDate }>): Promise<void> {
  const month = LocalDate.startOfMonth(LocalDate.parse(work.payload.month));
  const opened = await generatePeriod(ctx, { legalEntityId: work.payload.legalEntityId, month });
  await scheduleGeneration(ctx, work.payload.legalEntityId, LocalDate.addMonths(month, 1));
  await recordAuditEvent(ctx, {
    action: 'obligations.calendar.generated',
    subject: { kind: obligationPeriodKind, id: work.payload.legalEntityId, legalEntityId: work.payload.legalEntityId },
    reason: `${month}: ${opened}`,
  });
}

/**
 * Starts the register of every active Legal Entity of the Organization from the first day of the
 * month of `from` (this month by default): facts from that day on open obligations, the recurring
 * obligations of every month from then to the next month are opened now, and the month after is
 * scheduled. A Legal Entity already started keeps its start. Idempotent.
 */
export async function startGeneration(ctx: CommandContext, input: { from?: LocalDate | null } = {}): Promise<number> {
  const entities = (await listLegalEntities(ctx, {})).filter(entity => entity.active);
  if (entities.length === 0) throw refuse('domain_rule_violated', 'no_legal_entity');
  const today = LocalDate.startOfMonth(obligationsToday(ctx));
  const asked = LocalDate.startOfMonth(input.from ? LocalDate.parse(input.from) : today);
  let opened = 0;
  for (const entity of entities) {
    const [existing] = await ctx.tx.select().from(obligationsCalendar)
      .where(and(eq(obligationsCalendar.organizationId, ctx.organization.id), eq(obligationsCalendar.legalEntityId, entity.id)));
    const start = existing?.startedOn ?? asked;
    if (!existing) {
      const [row] = await ctx.tx.insert(obligationsCalendar).values({ organizationId: ctx.organization.id, legalEntityId: entity.id, startedOn: start }).returning();
      await recordAuditEvent(ctx, {
        action: 'obligations.calendar.started',
        subject: { kind: obligationPeriodKind, id: entity.id, legalEntityId: entity.id },
        changes: [{ table: obligationsCalendar, id: row!.id, fields: [{ column: obligationsCalendar.startedOn, to: start }] }],
      });
    }
    const last = LocalDate.addMonths(today, 1);
    let count = 0;
    for (let month = LocalDate.max(start, LocalDate.addMonths(today, -12)); LocalDate.compare(month, last) <= 0; month = LocalDate.addMonths(month, 1)) {
      count += await generatePeriod(ctx, { legalEntityId: entity.id, month });
    }
    await scheduleGeneration(ctx, entity.id, LocalDate.addMonths(today, 2));
    await recordAuditEvent(ctx, {
      action: 'obligations.calendar.generated',
      subject: { kind: obligationPeriodKind, id: entity.id, legalEntityId: entity.id },
      reason: `${start}..${last}: ${count}`,
    });
    opened += count;
  }
  return opened;
}
