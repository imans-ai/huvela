/**
 * The events the group publishes. Data holds references only, never a name or an identifier value.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';

/** A Person was created. */
export const personCreated = defineEventType('people.person.created.v1', z.object({ personId: Id.schema }));
