import { z } from 'zod';
import { acknowledgeIssue } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.equipment_issue', input: z.object({
  issueId: Id.schema,
  ceremony: z.object({ means: z.literal('on_behalf'), signedOn: LocalDate.schema.optional(), file: z.object({ name: z.string().min(1).max(255), content: z.string().min(1).max(14_000_000) }) }),
}), operation: acknowledgeIssue });
