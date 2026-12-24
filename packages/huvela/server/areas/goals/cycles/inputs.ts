/**
 * The shapes the cycle routes accept, as zod schemas. Shape only: the dates, the scope and the code
 * are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { APPROVAL_MODES, LATE_GOALS, PERSON_VISIBILITIES, SECOND_ASSESSMENTS, UPDATE_CADENCES } from './domain/cycle';

export const emptyQuery = z.object({});

export const idInput = z.object({ id: Id.schema });

const scope = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('organization') }),
  z.object({ kind: z.literal('org_unit'), unitId: Id.schema }),
  z.object({ kind: z.literal('legal_entity'), legalEntityId: Id.schema }),
]);

export const cycleSettingsInput = z.object({
  approval: z.enum(APPROVAL_MODES),
  goalWeights: z.boolean(),
  updateCadence: z.enum(UPDATE_CADENCES),
  graceDays: z.number().int(),
  notifyManagerOfStale: z.boolean(),
  secondAssessment: z.enum(SECOND_ASSESSMENTS),
  managerDeclaresStatus: z.boolean(),
  personGoalVisibility: z.enum(PERSON_VISIBILITIES),
  lateGoals: z.enum(LATE_GOALS),
  organizationReviewerRelationshipId: Id.schema.nullable(),
});

export const saveCycleInput = z.object({
  id: Id.schema.nullable().optional(),
  code: z.string().max(40),
  name: z.string().max(120),
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  parentId: Id.schema.nullable().optional(),
  scope,
  timeZone: TimeZone.schema,
  planLockOn: LocalDate.schema,
  closingOpensOn: LocalDate.schema,
  settings: cycleSettingsInput.partial().optional(),
});
