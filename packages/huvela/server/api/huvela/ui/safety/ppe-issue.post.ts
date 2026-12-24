import { z } from 'zod';
import { recordIssue } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.equipment_issue', input: z.object({
  relationshipId: Id.schema, itemId: Id.schema, quantity: z.number().int().positive(), size: z.string().optional(),
  issuedOn: LocalDate.schema, reason: z.enum(['first', 'wear', 'damage', 'loss', 'expiry', 'size_change', 'recatalogued']),
  guidance: z.string().trim().min(1).max(4000), exceptionReason: z.string().trim().max(2000).optional(),
}), operation: recordIssue });
