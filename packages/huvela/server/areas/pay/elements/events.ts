/**
 * The events the group publishes: references and dates only; and its Watched Stream.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { defineStream } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';

/** A Pay Element was created, changed or archived. */
export const elementSaved = defineEventType('pay.element.saved.v1', z.object({
  elementId: Id.schema,
}));

/** A classification version was approved or refused for a Legal Entity. */
export const classificationDecided = defineEventType('pay.classification.decided.v1', z.object({
  elementId: Id.schema,
  classificationId: Id.schema,
  legalEntityId: Id.schema,
  validFrom: LocalDate.schema,
  outcome: z.enum(['approved', 'refused']),
}));

/**
 * The Watched Stream of classification writes (ADR 0044): a classification is not a Timeline row,
 * so every proposal and decision reports itself here with the Legal Entity as subject, from the
 * version's first day. A payroll run's lock watches it for its Legal Entity.
 */
export const classificationStream = defineStream('pay.element_classification');
