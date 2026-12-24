/**
 * The `rosters` group's forms: a new roster and an Overtime Authorisation, with zod schemas of the
 * same shape as their routes. Every rule is checked by the commands; these only shape the input.
 */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const rosterSchema = z.object({
  establishmentId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  crewIds: z.array(z.string()).min(1).max(20),
  from: isoDate,
  to: isoDate,
});

export interface RosterState {
  establishmentId: string;
  name: string;
  crewIds: string[];
  from: string;
  to: string;
}

export const rosterState = (from: string, to: string): RosterState => ({ establishmentId: '', name: '', crewIds: [], from, to });

export const overtimeSchema = z.object({
  relationshipId: z.string().min(1),
  from: isoDate,
  to: isoDate,
  hours: z.number().positive().max(12),
  reason: z.string().trim().min(1).max(1000),
});

export interface OvertimeState {
  relationshipId: string;
  from: string;
  to: string;
  /** Hours a day; sent as seconds. */
  hours: number;
  reason: string;
}

export const overtimeState = (relationshipId: string, today: string): OvertimeState => ({ relationshipId, from: today, to: today, hours: 1, reason: '' });

export const newIdempotencyKey = (): string => `worktime-rosters:${globalThis.crypto.randomUUID()}`;
