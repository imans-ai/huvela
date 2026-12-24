/**
 * The event the group publishes: references only, never a name or an identifier value.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';

/** Two Persons were merged: every reference to `absorbedId` now names `survivorId`. */
export const personMerged = defineEventType('people.person.merged.v1', z.object({ mergeId: Id.schema, survivorId: Id.schema, absorbedId: Id.schema }));
