/** Route inputs of the `capture` group. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LOCATION_MODES, PHOTO_MODES, PUNCH_METHODS } from './schema';
import { punchZonesInput } from './zones';

export const savePolicyInput = z.object({
  establishmentId: Id.schema,
  methods: z.array(z.enum(PUNCH_METHODS)).min(1),
  location: z.enum(LOCATION_MODES),
  zones: punchZonesInput.optional(),
  photo: z.enum(PHOTO_MODES),
  noticeText: z.string().max(4000).nullable().optional(),
  assessmentNote: z.string().max(2000).nullable().optional(),
  evidenceRetentionMonths: z.number().int().optional(),
});

/** The worker's own evidence: always read under the self rule. */
export const myEvidenceInput = z.object({ journalId: Id.schema }).transform(input => ({ ...input, mine: true as const }));

/** Someone else's evidence: a reason is required (the operation refuses without one). */
export const staffEvidenceInput = z.object({ journalId: Id.schema, reason: z.string().min(1).max(2000) }).transform(input => ({ ...input, mine: false as const }));

export const nothing = z.object({});
