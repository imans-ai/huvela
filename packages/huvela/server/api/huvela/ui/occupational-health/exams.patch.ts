import { z } from 'zod';
import { confirmExemption, issueReferral, recordAppointment, recordPerformed } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { Instant, LocalDate } from '../../../../kernel/time';

const common = { examId: Id.schema, version: z.number().int().positive() };
const text = z.string().trim().min(1).max(200);
const input = z.discriminatedUnion('action', [
  z.strictObject({ ...common, action: z.literal('schedule'), at: Instant.schema, place: text, state: z.enum(['scheduled', 'no_show', 'cancelled']) }),
  z.strictObject({ ...common, action: z.literal('performed'), performedOn: LocalDate.schema, procedures: z.array(z.strictObject({ code: text, performedOn: LocalDate.schema })).max(50) }),
  z.strictObject({ ...common, action: z.literal('exempt') }),
  z.strictObject({ ...common, action: z.literal('referral'), clinicId: Id.schema, workerName: text }),
]);

const operation = defineCommand('occupational-health.manageExamWorklist', async (ctx, args: z.infer<typeof input>) => {
  const options = { expectedVersion: args.version };
  if (args.action === 'schedule') return recordAppointment(ctx, args, options);
  if (args.action === 'performed') return recordPerformed(ctx, args, options);
  if (args.action === 'referral') return issueReferral(ctx, args, options);
  return confirmExemption(ctx, args, options);
});

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.exams_manage', operation, input });
