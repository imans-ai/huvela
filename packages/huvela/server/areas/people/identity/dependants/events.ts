/**
 * The event the group publishes, when the decision is recorded, with the effective date and
 * references only: never a name, a birth date or a purpose's data. The area that owns the purpose
 * reacts to it.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';

export const DESIGNATION_CHANGES = ['applied', 'ended', 'cancelled', 'rejected', 'withdrawn', 'evidence_added'] as const;
export type DesignationChange = (typeof DESIGNATION_CHANGES)[number];

/** A Dependant Designation was applied, ended, cancelled, refused or withdrawn, or got evidence. */
export const designationChanged = defineEventType('people.designation.changed.v1', z.object({
  designationId: Id.schema,
  dependantId: Id.schema,
  personId: Id.schema,
  purpose: z.string(),
  legalEntityId: Id.schema,
  relationshipId: Id.schema.nullable(),
  change: z.enum(DESIGNATION_CHANGES),
  effectiveDate: LocalDate.schema,
}));
