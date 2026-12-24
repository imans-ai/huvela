import { z } from 'zod';
import { recordQuotaAssessment } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const text = z.string().trim().min(1).max(180);
const input = z.strictObject({ relationshipId: Id.schema, assessedOn: LocalDate.schema, validUntil: LocalDate.schema.nullable(),
  status: z.enum(['eligible', 'not_eligible']), qualification: z.enum(['certified_disability', 'rehabilitated']).optional(),
  assessor: z.strictObject({ name: text, council: text, registration: text }), content: z.base64().min(1).max(7_000_000) });

const operation = defineCommand('occupational-health.assessFromWorklist', (ctx, { content, ...args }: z.infer<typeof input>) => recordQuotaAssessment(ctx, {
  ...args, file: { name: 'quota-assessment.pdf', content },
}));

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.quota_assess', operation, input });
