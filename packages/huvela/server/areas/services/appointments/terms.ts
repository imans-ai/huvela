import { z } from 'zod';
import { SERVICES_HANDLE } from '../desk/kinds';
import { SERVICES_CONFIGURE } from '../offer/kinds';

export const APPOINTMENT_CLASSES = ['employment', 'health_occupational'] as const;
export const APPOINTMENT_MODES = ['in_person', 'phone', 'video'] as const;
export const SELF = 'huvela.self.use';
export const HANDLE = SERVICES_HANDLE;
export const CONFIGURE = SERVICES_CONFIGURE;
export const COPY = 'huvela.services.appointments';
export const termsInput = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/),
  desk: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  minutes: z.number().int().min(5).max(480),
  buffer: z.number().int().min(0).max(120).optional(),
  modes: z.array(z.enum(APPOINTMENT_MODES)).min(1).max(3).readonly(),
  place: z.string().trim().min(1).max(300).optional(),
  videoLink: z.url({ protocol: /^https$/ }).max(500).optional(),
  leadDays: z.number().int().min(0).max(30).optional(),
  horizonDays: z.number().int().min(1).max(90).optional(),
  cutoffMinutes: z.number().int().min(0).max(2880).optional(),
  openLimit: z.number().int().min(1).max(10).optional(),
  assignment: z.enum(['pooled', 'named']).optional(),
  dataClass: z.enum(APPOINTMENT_CLASSES).optional(),
  restricted: z.boolean().optional(),
  reason: z.enum(['none', 'optional', 'required']).optional(),
  bookableBy: z.array(z.enum(['self', 'agent', 'manager'])).max(3).readonly().optional(),
  retired: z.boolean().optional(),
});

export type TypeInput = z.input<typeof termsInput> & { readonly audience?: unknown };

export function normalize(input: z.output<typeof termsInput>, ownerModule: string) {
  const restricted = ownerModule !== 'services' || input.restricted === true;
  return {
    label: input.label, minutes: input.minutes, buffer: input.buffer ?? 0, modes: [...new Set(input.modes)],
    place: input.place ?? null, videoLink: input.videoLink ?? null, leadDays: input.leadDays ?? 1,
    horizonDays: input.horizonDays ?? 30, cutoffMinutes: input.cutoffMinutes ?? 120, openLimit: input.openLimit ?? 1,
    assignment: input.assignment ?? 'pooled', dataClass: input.dataClass ?? 'employment', restricted,
    reason: ownerModule === 'services' ? input.reason ?? 'none' : 'none' as const,
    bookableBy: [...new Set(input.bookableBy ?? (ownerModule === 'services' ? ['self', 'agent'] as const : ['agent'] as const))]
      .filter(opener => !restricted || opener !== 'manager'),
    ownerModule, retired: input.retired ?? false,
  };
}

export type Terms = ReturnType<typeof normalize>;
