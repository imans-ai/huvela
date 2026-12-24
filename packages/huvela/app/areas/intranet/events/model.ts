export interface CalendarEntry {
  id: string;
  date: string;
  title: string;
  labelKey?: string;
  layer: string;
  href?: string;
  through?: string;
  status?: EventStatus;
  location?: string;
}

export interface CalendarView {
  from: string;
  to: string;
  items: CalendarEntry[];
  layers: { key: string; labelKey: string }[];
  publishSpaces: { id: string; name: string; company: boolean }[];
  canInviteAudience: boolean;
}

export type EventStatus = 'scheduled' | 'postponed' | 'cancelled' | 'held';
type Response = 'invited' | 'going' | 'not_going' | 'waitlisted' | 'cancelled';
export interface EventDetail {
  id: string;
  title: string;
  bodyHtml: string;
  locale: string;
  status: EventStatus;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  startsLocal: string;
  endsLocal: string;
  from: string;
  to: string;
  zone: string;
  place: string | null;
  link: string | null;
  offHours: boolean;
  reminderDays: number;
  rsvp: 'none' | 'open' | 'invite';
  series: boolean;
  capacity: number | null;
  photographyNotice: string | null;
  counts: { going: number; notGoing: number; waitlisted: number };
  responses: { personId: string; name: string | null; state: Response; prefersNoPhoto: boolean }[] | null;
  myResponse: Response | null;
  myPhotoPreference: boolean;
  canRespond: boolean;
  canManage: boolean;
  version: number;
}

export const endpoint = '/api/huvela/ui/intranet/events';

export function moveMonth(day: string, step: number) {
  const date = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 10);
}

export function monthDays(first: string) {
  const days: string[] = [];
  const date = new Date(`${first}T12:00:00Z`);
  const start = (date.getUTCDay() + 6) % 7;
  for (let i = 0; i < start; i++) days.push('');
  const last = moveMonth(first, 1);
  while (date.toISOString().slice(0, 10) < last) {
    days.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}
