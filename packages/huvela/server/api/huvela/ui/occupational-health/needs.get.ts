import { z } from 'zod';
import { examNeeds } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const input = z.object({ relationshipId: Id.schema, date: LocalDate.schema });
const operation = defineQuery('occupational-health.needsForRelationship', (ctx, args: z.infer<typeof input>) => examNeeds(ctx, { scope: { relationshipIds: [args.relationshipId] }, asOf: args.date }));
export default defineHuvelaRoute({ permission: 'huvela.occupational_health.view', input, operation });
