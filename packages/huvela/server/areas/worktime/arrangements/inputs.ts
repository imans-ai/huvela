/**
 * The shapes the `arrangements` group's routes accept, as zod schemas (the screens mirror them in
 * their forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { BREAK_RECORDINGS, HOLIDAY_TREATMENTS, STANDBY_LOCATIONS } from './domain/schedules';

const text = (max: number) => z.string().trim().min(1).max(max);

const wallTime = z.object({ day: z.union([z.literal(0), z.literal(1)]), time: LocalTime.schema });

const segment = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('work'), from: wallTime, to: wallTime }),
  z.object({
    kind: z.literal('break'),
    from: wallTime.nullable(),
    to: wallTime.nullable(),
    durationSeconds: z.number().int().min(1).max(86_400),
    paid: z.boolean(),
    recording: z.enum(BREAK_RECORDINGS),
  }),
  z.object({ kind: z.literal('standby'), from: wallTime, to: wallTime, location: z.enum(STANDBY_LOCATIONS) }),
]);

export const templateContent = z.object({
  segments: z.array(segment).min(1).max(24),
  attribution: z.literal('start_date').default('start_date'),
  punchWindow: z.object({ leadSeconds: z.number().int().min(0).max(21_600), lagSeconds: z.number().int().min(0).max(21_600) }),
  holidayTreatment: z.enum(HOLIDAY_TREATMENTS),
});

export const shiftTemplateInput = z.object({
  code: text(40),
  name: text(120),
  content: templateContent,
  active: z.boolean().optional(),
});

export const shiftTemplateChange = shiftTemplateInput.extend({ id: Id.schema });

const scheduleContent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pattern'), cycle: z.array(Id.schema.nullable()).min(1).max(56) }),
  z.object({
    kind: z.literal('flexible'),
    targets: z.array(z.number().int().min(0).max(86_400)).length(7),
    coreWindow: z.object({ from: LocalTime.schema, to: LocalTime.schema }).nullable(),
  }),
  z.object({ kind: z.literal('rostered') }),
  z.object({ kind: z.literal('as_worked') }),
]);

export const scheduleInput = z.object({
  code: text(40),
  name: text(120),
  legalEntityId: Id.schema.nullish(),
  content: scheduleContent,
  active: z.boolean().optional(),
});

export const scheduleChange = scheduleInput.extend({ id: Id.schema });

export const crewInput = z.object({
  establishmentId: Id.schema,
  code: text(40),
  name: text(120),
  anchorDate: LocalDate.schema,
  activeFrom: LocalDate.schema,
  activeUntil: LocalDate.schema.nullish(),
  rosterVisible: z.boolean().optional(),
});

export const crewChange = crewInput.extend({ id: Id.schema });

export const choicesQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  establishmentId: Id.schema.nullish(),
});

export const timeTabQuery = z.object({
  personId: Id.schema,
  date: LocalDate.schema.optional(),
});

export const empty = z.object({});
