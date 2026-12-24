import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { frequencies, rsvpModes } from './schema';

const timing = z.union([
  z.object({ zone: z.string(), startsAt: z.string(), endsAt: z.string() }),
  z.object({ zone: z.string(), startsLocal: z.iso.datetime({ local: true }), endsLocal: z.iso.datetime({ local: true }) }),
  z.object({ zone: z.string(), from: z.string(), to: z.string() }),
]);
export const byId = z.object({ id: Id.schema });
export const calendar = z.object({ from: LocalDate.schema.optional(), to: LocalDate.schema.optional(), layers: z.array(z.string()).optional() });
export const save = z.object({
  id: Id.schema.optional(), spaceId: Id.schema.optional(), locale: z.string().optional(), title: z.string(), bodyHtml: z.string(), timing,
  place: z.string().nullish(), link: z.string().nullish(), capacity: z.number().nullable().optional(), rsvp: z.enum(rsvpModes).optional(),
  photographyNotice: z.string().nullish(), offHours: z.boolean().optional(), reminderDays: z.number().optional(),
  organiserIds: z.array(Id.schema).max(30).optional(), invitees: z.array(Id.schema).max(1000).optional(), inviteAudience: z.unknown().optional(),
  series: z.object({ frequency: z.enum(frequencies), until: LocalDate.schema }).optional(), scope: z.enum(['one', 'following', 'future']).optional(),
});
export const respond = byId.extend({ response: z.enum(['going', 'not_going']), prefersNoPhoto: z.boolean().optional() });
export const postpone = byId.extend({ timing });
