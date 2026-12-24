import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { parsePlayerContent } from './player-content';

const label = z.string().trim().min(1).max(240);
const description = z.string().trim().max(15000);
const minutes = z.number().int().min(0).max(60000);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,79}$/);

export const definitionInput = z.object({
  title: label,
  summary: description.default(''),
  language: label.default('pt-BR'),
  programme: description.default(''),
  inPersonMinutes: minutes.default(0),
  distanceMinutes: minutes.default(0),
  minimumAttendance: z.number().int().min(1).max(100).default(100),
  deliveryConstraint: z.enum(['any', 'in_person_only']).default('any'),
  activities: z.array(z.object({
    key,
    kind: z.enum(['text', 'document', 'link', 'video', 'quiz', 'session_attendance', 'practical_signoff', 'external_upload']),
    required: z.boolean(),
    minutes: minutes.default(0),
    parameters: z.record(z.string(), z.unknown()).default({}),
  }).refine((activity) => {
    if (activity.kind === 'text' || activity.kind === 'quiz') return parsePlayerContent(activity).success;
    if (['link', 'document', 'video'].includes(activity.kind) && Object.keys(activity.parameters).length) return parsePlayerContent(activity).success;
    return true;
  }, { path: ['parameters'], message: 'Valid content for this activity kind' })).min(1).max(100).refine(rows => new Set(rows.map(row => row.key)).size === rows.length),
  technicalResponsibleId: Id.schema.optional(),
  programmeOwnerId: Id.schema.optional(),
  providerId: Id.schema.optional(),
  pedagogicalProjectId: Id.schema.optional(),
  revalidatedOn: LocalDate.schema.optional(),
  certificateTemplateId: Id.schema.optional(),
  competencyIds: z.array(Id.schema).max(100).default([]),
  trainingStandard: key.optional(),
  selfEnrolment: z.enum(['open', 'approval', 'assigned_only']).default('assigned_only'),
  discreet: z.boolean().default(false),
});

export const saveItemInput = z.object({ id: Id.schema.optional(), code: key, definition: definitionInput });

export const instructorDetailsInput = z.object({
  name: label,
  qualification: label,
  registration: label.optional(),
  providerId: Id.schema.optional(),
  evidenceDocumentId: Id.schema.optional(),
  mayBeTechnicalResponsible: z.boolean().default(false),
});
export const saveInstructorInput = instructorDetailsInput.extend({ id: Id.schema.optional(), personId: Id.schema.optional() });

export const sessionDateInput = z.object({
  id: Id.schema.optional(),
  from: Instant.schema,
  to: Instant.schema,
  zone: TimeZone.schema,
  place: label,
});
export const sessionPlanInput = z.object({
  dates: z.array(sessionDateInput).min(1).max(100),
  seats: z.number().int().min(1).max(1000),
  waitingList: z.boolean().default(false),
  instructorIds: z.array(Id.schema).min(1).max(30),
  technicalResponsibleId: Id.schema.optional(),
  enrolmentDeadline: Instant.schema.optional(),
  cancellationDeadline: Instant.schema.optional(),
  trainingKind: z.enum(['initial', 'periodic', 'eventual']).default('initial'),
  reason: description.optional(),
});
export const scheduleSessionInput = sessionPlanInput.extend({ itemVersionId: Id.schema, legalEntityId: Id.schema });
export const changeSessionInput = sessionPlanInput.extend({ sessionId: Id.schema, state: z.enum(['planned', 'open', 'closed', 'held']).optional() });

export type ItemDefinition = z.output<typeof definitionInput> & { readonly competencyVersionIds?: readonly Id[] };
export type InstructorDetails = z.output<typeof instructorDetailsInput>;
export type SessionPlan = Omit<z.output<typeof sessionPlanInput>, 'dates'> & { dates: (Omit<z.output<typeof sessionDateInput>, 'id'> & { id: Id })[] };
export type SessionState = 'planned' | 'open' | 'closed' | 'held' | 'sealed' | 'cancelled';
