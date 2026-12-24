/**
 * The shapes the `rosters` group's routes accept, as zod schemas. Shape only: every rule is checked
 * by the commands and queries.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { PLANNED_KINDS } from './domain/checks';

const time = z.string().regex(/^\d{2}:\d{2}(?::\d{2})?$/);

const segment = z.object({
  kind: z.enum(['work', 'break', 'standby']),
  from: time,
  fromNextDay: z.boolean().optional(),
  to: time,
  toNextDay: z.boolean().optional(),
  location: z.enum(['remote', 'on_premises']).nullish(),
});

const shift = z.object({
  relationshipId: Id.schema,
  date: LocalDate.schema,
  kind: z.enum(PLANNED_KINDS),
  templateId: Id.schema.nullish(),
  segments: z.array(segment).max(12).nullish(),
  label: z.string().trim().max(40).nullish(),
});

const roster = z.object({
  establishmentId: Id.schema,
  name: z.string().trim().min(1).max(120),
  crewIds: z.array(Id.schema).min(1).max(20),
  from: LocalDate.schema,
  to: LocalDate.schema,
  shifts: z.array(shift).max(5000),
});

/** A new roster with its first draft. */
export const createRosterInput = roster;

/** A roster's new draft (the roster's version goes in `If-Match`). */
export const saveRosterInput = roster.extend({ rosterId: Id.schema });

export const rosterQuery = z.object({ rosterId: Id.schema });

export const rostersQuery = z.object({ establishmentId: Id.schema.optional() });

export const publishInput = z.object({
  rosterId: Id.schema,
  overrideReason: z.string().trim().max(1000).nullish(),
});

export const myRosterQuery = z.object({
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
});
