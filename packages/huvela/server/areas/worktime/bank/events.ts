/**
 * Outbox events of the `bank` group, references only: `worktime.hourBank.posted.v1` announces
 * movements posted to a relationship's ledger (at a closing, by a manual entry or a reversal).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

export const hourBankPosted = defineEventType('worktime.hourBank.posted.v1', z.object({
  relationshipId: Id.schema,
  sheetId: Id.schema.nullable(),
  from: LocalDate.schema,
  to: LocalDate.schema,
}));
