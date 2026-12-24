import { z } from 'zod';
import { recordDetermination } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const text = z.string().trim().min(1).max(180);
const input = z.strictObject({
  examId: Id.schema, version: z.number().int().positive(), official: text, determinedOn: LocalDate.schema,
  functionCode: text, physician: z.strictObject({ name: text, council: text, registration: text, jurisdiction: text }),
  content: z.base64().min(1).max(7_000_000), clinical: z.boolean(),
});

const operation = defineCommand('occupational-health.concludeFromWorklist', (ctx, args: z.infer<typeof input>) => recordDetermination(ctx, {
  examId: args.examId, official: args.official, determinedOn: args.determinedOn, scope: { functionCode: args.functionCode }, physician: args.physician,
  certificate: { file: { name: 'fitness-certificate.pdf', content: args.content }, clinical: args.clinical, writeOnly: args.clinical },
}, { expectedVersion: args.version }));

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.determine', operation, input });
