/**
 * The shapes the `meetings` routes accept, as zod schemas. Shape only: every rule is checked by the
 * operations.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { ACTION_ITEM_STATES, AGENDA_REFERENCE_KINDS, CADENCES, MEETING_STATES, SERIES_KINDS } from './domain/series';

const text = (max: number) => z.string().max(max);

export const nothing = z.object({});

export const seriesRef = z.object({ seriesId: Id.schema });

export const meetingRef = z.object({ meetingId: Id.schema });

export const scopeInput = z.object({ scope: z.enum(['team', 'organization']) });

export const startInput = z.object({
  kind: z.enum(SERIES_KINDS),
  relationshipId: Id.schema,
  cadence: z.enum(CADENCES).nullish(),
});

export const planInput = z.object({
  seriesId: Id.schema,
  on: LocalDate.schema,
  time: LocalTime.schema.nullish(),
  timeZone: TimeZone.schema.nullish(),
  agendaTopics: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
});

export const agendaInput = z.object({
  meetingId: Id.schema,
  itemId: Id.schema.nullish(),
  text: text(1000).nullish(),
  reference: z.object({ kind: z.enum(AGENDA_REFERENCE_KINDS), id: Id.schema }).nullish(),
  done: z.boolean().nullish(),
  remove: z.boolean().nullish(),
});

export const notesInput = z.object({ meetingId: Id.schema, notes: text(20_000).nullable() });

export const authorNoteInput = z.object({ meetingId: Id.schema, body: text(20_000).nullable() });

export const stateInput = z.object({ meetingId: Id.schema, state: z.enum(MEETING_STATES) });

export const actionItemInput = z.object({
  seriesId: Id.schema,
  itemId: Id.schema.nullish(),
  text: text(1000).nullish(),
  ownerPersonId: Id.schema.nullish(),
  dueOn: LocalDate.schema.nullish(),
  state: z.enum(ACTION_ITEM_STATES).nullish(),
  meetingId: Id.schema.nullish(),
});

export const handoverInput = z.object({ seriesId: Id.schema, body: text(20_000) });

export const shareInput = z.object({ seriesId: Id.schema, withSeriesId: Id.schema });
