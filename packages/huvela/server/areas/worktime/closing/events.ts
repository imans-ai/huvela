/**
 * Outbox events of the `closing` group, references only: a sheet version closed, a
 * sheet reopened, a Carried Difference created.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

export const sheetClosed = defineEventType('worktime.sheet.closed.v1', z.object({
  sheetId: Id.schema,
  relationshipId: Id.schema,
  periodId: Id.schema,
  sheetVersion: z.number().int(),
  final: z.boolean(),
}));

export const sheetReopened = defineEventType('worktime.sheet.reopened.v1', z.object({
  sheetId: Id.schema,
  previousSheetId: Id.schema,
  relationshipId: Id.schema,
  periodId: Id.schema,
}));

export const carriedDifferenceCreated = defineEventType('worktime.carriedDifference.created.v1', z.object({
  carriedDifferenceId: Id.schema,
  relationshipId: Id.schema,
  targetSheetId: Id.schema,
}));
