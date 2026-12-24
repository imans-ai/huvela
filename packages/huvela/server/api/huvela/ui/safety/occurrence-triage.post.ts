import { z } from 'zod';
import { occurrenceConsequences, occurrenceKinds, triage } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: triage, input: z.object({
  id: Id.schema, kind: z.enum(occurrenceKinds), consequence: z.enum(occurrenceConsequences), potentialSeverity: z.string().trim().min(1), codes: z.record(z.string(), z.string()).optional(),
  parties: z.array(z.object({ relationshipId: Id.schema.optional(), stub: z.object({ name: z.string(), role: z.enum(['visitor', 'contractor_worker', 'customer', 'public']), externalPartyId: Id.schema.optional() }).optional(), role: z.string(), injured: z.boolean(), injury: z.object({ bodyPart: z.string(), side: z.string().optional(), nature: z.string() }).optional() })).optional(),
  witnesses: z.array(z.object({ relationshipId: Id.schema.optional(), name: z.string().optional(), statementId: Id.schema.optional() })).optional(),
}) });
