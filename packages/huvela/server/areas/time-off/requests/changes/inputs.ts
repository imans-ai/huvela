/**
 * The shapes the change routes accept, as zod schemas (the screens mirror them). Shape only: the
 * commands check every rule.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../../kernel/time';
import { DAY_PARTS } from '../../entitlements/domain/units';

const period = z.object({
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  dayPart: z.enum(DAY_PARTS),
  startTime: LocalTime.schema.nullish(),
  endTime: LocalTime.schema.nullish(),
});

export const amendInput = z.object({
  requestId: Id.schema,
  periods: z.array(period).min(1).max(10),
  note: z.string().trim().max(1000).nullish(),
});

export const cancellationInput = z.object({ requestId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const changesQuery = z.object({ requestId: Id.schema, lens: z.enum(['self', 'team', 'hr']).nullish() });
