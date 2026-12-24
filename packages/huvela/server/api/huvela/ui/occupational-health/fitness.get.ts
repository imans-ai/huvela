import { z } from 'zod';
import { fitness } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const input = z.object({ relationshipId: Id.schema, date: LocalDate.schema });
export default defineHuvelaRoute({ permission: 'huvela.occupational_health.view', input, operation: fitness });
