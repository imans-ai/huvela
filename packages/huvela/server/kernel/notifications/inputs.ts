/**
 * The shapes the notifications routes accept, as zod schemas (the screens mirror them). Shape only:
 * every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { type DayOfWeek, LocalTime } from '../time';
import { CHANNELS } from './domain/channels';
import { ESTABLISHMENT_WINDOW_SETTINGS } from './domain/contact-window';

const channels = z.array(z.enum(CHANNELS)).max(CHANNELS.length);
const typeKey = z.string().trim().min(1).max(120);

export const none = z.object({});

export const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  unread: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
});

export const byId = z.object({ id: Id.schema });

export const readInput = z.object({ ids: z.array(Id.schema).max(200).nullish() });

export const settingInput = z.object({ type: typeKey, enabled: z.boolean(), channels });

export const preferenceInput = z.object({ type: typeKey, muted: channels });

/** One type or one Notification Category (its copy key); the command refuses neither or both. */
export const resetPreferenceInput = z.object({ type: typeKey.nullish(), category: z.string().trim().min(1).max(160).nullish() });

const span = z.object({ day: z.number().int().min(1).max(7).transform(day => day as DayOfWeek), from: LocalTime.schema, to: LocalTime.schema });

export const contactRelaxedInput = z.object({ relaxed: z.boolean() });

export const establishmentWindowInput = z.object({
  establishmentId: Id.schema,
  setting: z.enum(ESTABLISHMENT_WINDOW_SETTINGS),
  window: z.array(span).max(21).nullish(),
});
