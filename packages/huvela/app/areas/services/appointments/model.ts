export const api = '/api/huvela/ui/services/appointments';
export const copy = 'huvela.services.appointments';
export type Mode = 'in_person' | 'phone' | 'video';
export interface Appointment {
  id: string; version: number; relationshipId: string; typeKey: string | null; label: string | null;
  start: string; end: string; zone: string; mode: Mode; place: string | null; videoLink: string | null;
  state: 'booked' | 'cancelled' | 'completed' | 'no_show'; companyInitiated: boolean; rescheduleRequested: boolean;
  cancellationReason: string | null;
}
export interface Offer { key: string; label: string; relationshipId: string; modes: Mode[]; reason: 'none' | 'optional' | 'required'; place: string | null }
export interface Slot { start: string; end: string; zone: string; agentId: string | null; agentName?: string | null }
export interface CalendarEntry { kind: 'appointment' | 'block'; start: string; end: string; detail: Appointment | null; name: string | null; agentAway: boolean }

export function dateOffset(days = 0): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + days);
  return now.toISOString().slice(0, 10);
}

export function showTime(start: string, locale: string, timeZone = 'UTC'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(start));
}

export function utcInput(value: string): string {
  return `${value}Z`;
}
