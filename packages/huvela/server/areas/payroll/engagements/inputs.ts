/** The shapes the group's routes accept. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ENGAGEMENT_KINDS } from './schema';

export const engagementList = z.object({ legalEntityId: Id.schema.optional() });

export const engagementInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  kind: z.enum(ENGAGEMENT_KINDS),
  processorName: z.string().trim().min(1).max(160),
  runKinds: z.array(z.string().min(1).max(40)).max(20).nullish(),
  validFrom: LocalDate.schema,
  validUntil: LocalDate.schema.nullish(),
  note: z.string().max(500).nullish(),
});

export const engagementChange = engagementInput.extend({ engagementId: Id.schema }).transform(({ engagementId, ...rest }) => ({ ...rest, id: engagementId }));

export const codesQuery = z.object({ engagementId: Id.schema });

export const codesInput = z.object({
  engagementId: Id.schema,
  validFrom: LocalDate.schema,
  codes: z.array(z.object({ elementId: Id.schema, code: z.string().max(30).nullable() })).max(500),
});
