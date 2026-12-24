/**
 * The pure part of the appointment form: its state, the client schema of the same shape as the
 * routes' fields, and the proposal the fields describe for each action. No Nuxt or Vue runtime
 * import.
 */
import { z } from 'zod';
import type { AppointmentAction, PreviewPayload } from './types';

export const appointmentSchema = z.object({
  relationshipId: z.string(),
  from: z.string(),
  until: z.string(),
  lastDay: z.string(),
  reason: z.string().max(500),
});

/** A type alias, not an interface: the form's state must be assignable to `UForm`'s `Record<string, unknown>`. */
export type AppointmentFormState = {
  relationshipId: string;
  from: string;
  until: string;
  lastDay: string;
  reason: string;
};

/** The fields of a newly opened form: the page's date as the first (or last) day. */
export const appointmentFormState = (on: string): AppointmentFormState => ({ relationshipId: '', from: on, until: '', lastDay: on, reason: '' });

/** The fields of the form, by name, for placing a refusal. */
export const APPOINTMENT_FIELDS: readonly string[] = Object.keys(appointmentFormState(''));

/**
 * The proposal the fields describe, or `null` while a required one is empty: a head needs who and
 * from when; an Acting Manager also the last day; ending an appointment its last day.
 */
export function appointmentPayload(input: { action: AppointmentAction; unitId: string; appointmentId: string | null; state: AppointmentFormState }): PreviewPayload | null {
  const { action, unitId, appointmentId, state } = input;
  if (action === 'end') {
    if (!appointmentId || !state.lastDay) return null;
    return { action: 'end', appointmentId, lastDay: state.lastDay, reason: state.reason.trim() || null };
  }
  if (!state.relationshipId || !state.from) return null;
  if (action === 'head') return { action: 'head', unitId, relationshipId: state.relationshipId, from: state.from, until: state.until || null };
  if (!state.until) return null;
  return { action: 'acting', unitId, coveredRelationshipId: null, relationshipId: state.relationshipId, from: state.from, until: state.until };
}
